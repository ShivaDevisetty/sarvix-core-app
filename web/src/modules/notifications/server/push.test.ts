import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { generateVapidKeys, sendPush, vapidJwt } from "./push";

const b64urlDecode = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

describe("VAPID", () => {
  it("signs a JWT the public key verifies", async () => {
    const keys = await generateVapidKeys();
    const jwt = await vapidJwt("https://fcm.googleapis.com", { ...keys, subject: "mailto:ops@example.test" }, Date.UTC(2026, 11, 9));
    const [header, claims, signature] = jwt.split(".");
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(header)))).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(claims)))).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "mailto:ops@example.test" });
    const pub = await crypto.subtle.importKey("raw", b64urlDecode(keys.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, b64urlDecode(signature), new TextEncoder().encode(`${header}.${claims}`));
    expect(valid).toBe(true);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("push delivery", async () => {
  const { createTestAccount, deleteTestAccounts } = await import("@/test/accounts");
  let account: Awaited<ReturnType<typeof createTestAccount>>;
  let db: import("@/generated/prisma/client").PrismaClient;
  const env = { ...process.env };

  beforeAll(async () => {
    account = await createTestAccount("push");
    db = (await import("@/server/db")).requireDb();
    const keys = await generateVapidKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    const rsa = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", rsa.privateKey));
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`;
    process.env.FCM_SERVICE_ACCOUNT = JSON.stringify({ project_id: "sarvix-test", client_email: "push@sarvix-test.iam.example", private_key: pem });
  });
  afterAll(async () => {
    process.env = env;
    await deleteTestAccounts(account);
  });

  it("sends an empty VAPID push and an FCM message, and drops expired devices", async () => {
    await db.pushSubscription.createMany({
      data: [
        { userId: account.userId, kind: "web", endpoint: "https://push.example.test/send/live" },
        { userId: account.userId, kind: "web", endpoint: "https://push.example.test/send/expired" },
        { userId: account.userId, kind: "fcm", endpoint: `fcm-token-${account.userId}` },
      ],
    });
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchStub = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (String(url).endsWith("/expired")) return new Response(null, { status: 410 });
      if (String(url).includes("oauth2")) return Response.json({ access_token: "ya29.test", expires_in: 3600 });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    const delivered = await sendPush(db, account.userId, { title: "Dentist", body: "Starts 9:30", link: "/calendar", notificationId: "n1" }, fetchStub);
    expect(delivered).toBe(2);

    const web = calls.find((c) => c.url.endsWith("/live"))!;
    const headers = web.init.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    expect(web.init.body).toBeUndefined(); // no payload leaves the server

    const fcm = calls.find((c) => c.url.includes("fcm.googleapis.com"))!;
    expect(fcm.url).toBe("https://fcm.googleapis.com/v1/projects/sarvix-test/messages:send");
    expect(JSON.parse(String(fcm.init.body)).message).toMatchObject({ token: `fcm-token-${account.userId}`, notification: { title: "Dentist" } });

    const left = await db.pushSubscription.findMany({ where: { userId: account.userId } });
    expect(left.map((s) => s.endpoint).sort()).toEqual([`fcm-token-${account.userId}`, "https://push.example.test/send/live"]);
  });
});
