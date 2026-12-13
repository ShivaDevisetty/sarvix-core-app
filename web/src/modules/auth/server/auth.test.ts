import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createAuth, type Auth } from "./auth";
import { createPrismaClient } from "@/server/db";
import { devOutbox } from "./mail";
import { createInvitation } from "./registration";

const DATABASE_URL = process.env.DATABASE_URL;
const BASE = "http://localhost:3000";
const PASSWORD = "correct horse battery";

/** Each test uses its own client IP so rate limits don't leak between tests. */
function client(auth: Auth) {
  const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const call = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    auth.handler(
      new Request(`${BASE}/api/auth${path}`, {
        method: init.method ?? (init.body ? "POST" : "GET"),
        // An empty string removes a default header (e.g. no Origin, like the mobile app).
        headers: Object.fromEntries(
          Object.entries({
            "content-type": "application/json",
            origin: BASE,
            "x-forwarded-for": ip,
            ...init.headers,
          }).filter(([, value]) => value !== ""),
        ),
        body: init.body ? JSON.stringify(init.body) : undefined,
      }),
    );
  return { call };
}

/** RFC 6238 code for a base32 secret (what an authenticator app shows). */
function totp(secret: string, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/=+$/, "")].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const offset = h[19] & 15;
  return String((h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const uniqueEmail = () => `test-${randomUUID()}@example.test`;

function lastLinkTo(email: string, path: string): string {
  const message = [...devOutbox].reverse().find((m) => m.to === email && m.text.includes(path));
  if (!message) throw new Error(`No email with ${path} sent to ${email}`);
  const url = message.text.match(/https?:\/\/\S+/)?.[0];
  if (!url) throw new Error("Email has no link");
  return url;
}

describe.skipIf(!DATABASE_URL)("account authentication", () => {
  let db: PrismaClient;
  let auth: Auth;

  beforeAll(() => {
    process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";
    process.env.HIBP = "off"; // no network calls from tests
    delete process.env.REGISTRATION_MODE;
    db = createPrismaClient(DATABASE_URL!);
    auth = createAuth(db);
  });

  afterAll(async () => {
    // Only this file's accounts: other example.test users may be local dev data.
    const mine = { startsWith: "test-", endsWith: "@example.test" };
    await db.user.deleteMany({ where: { email: mine } });
    await db.invitation.deleteMany({ where: { usedByEmail: mine } });
    await db.$disconnect();
  });

  async function signUp(c: ReturnType<typeof client>, email: string, extra: Record<string, unknown> = {}) {
    return c.call("/sign-up/email", { body: { name: "Asha", email, password: PASSWORD, ...extra } });
  }

  async function verify(c: ReturnType<typeof client>, email: string) {
    const link = new URL(lastLinkTo(email, "/verify-email"));
    return c.call(`/verify-email${link.search}`);
  }

  it("signs up, requires verification, then signs in", async () => {
    const c = client(auth);
    const email = uniqueEmail();

    const signUpRes = await signUp(c, email);
    expect(signUpRes.status).toBe(200);
    const user = await db.user.findUniqueOrThrow({ where: { email }, include: { settings: true } });
    expect(user.emailVerified).toBe(false);
    expect(user.settings).not.toBeNull(); // settings row created with the account

    const blocked = await c.call("/sign-in/email", { body: { email, password: PASSWORD } });
    expect(blocked.status).toBe(403);

    const verified = await verify(c, email);
    expect([200, 302]).toContain(verified.status);
    expect((await db.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(true);

    const signIn = await c.call("/sign-in/email", { body: { email, password: PASSWORD } });
    expect(signIn.status).toBe(200);
    const token = signIn.headers.get("set-auth-token");
    expect(token).toBeTruthy();

    // Flutter path: bearer token reads the session.
    const session = await c.call("/get-session", { headers: { authorization: `Bearer ${token}` } });
    const body = (await session.json()) as { user?: { email: string } } | null;
    expect(body?.user?.email).toBe(email);
  });

  it("accepts a mobile client that sends no Origin header or cookies", async () => {
    const c = client(auth);
    const email = uniqueEmail();
    const noOrigin = { origin: "", "user-agent": "Dart/3.13 (dart:io)" };
    expect((await c.call("/sign-up/email", { headers: noOrigin, body: { name: "Mo", email, password: PASSWORD } })).status).toBe(200);
    await verify(c, email);
    const signIn = await c.call("/sign-in/email", { headers: noOrigin, body: { email, password: PASSWORD } });
    expect(signIn.status).toBe(200);
    const token = signIn.headers.get("set-auth-token")!;
    const out = await c.call("/sign-out", { headers: { ...noOrigin, authorization: `Bearer ${token}` }, body: {} });
    expect(out.status).toBe(200);
    expect(await (await c.call("/get-session", { headers: { authorization: `Bearer ${token}` } })).json()).toBeNull();
  });

  it("completes two-step sign-in from the mobile app (cookie relay, no Origin)", async () => {
    const c = client(auth);
    const email = uniqueEmail();
    const mobile = { origin: "", "user-agent": "Dart/3.13 (dart:io)" };
    await signUp(c, email);
    await verify(c, email);
    const token = (await c.call("/sign-in/email", { headers: mobile, body: { email, password: PASSWORD } })).headers.get("set-auth-token")!;
    const bearer = { ...mobile, authorization: `Bearer ${token}` };

    const enable = await c.call("/two-factor/enable", { headers: bearer, body: { password: PASSWORD } });
    expect(enable.status).toBe(200);
    const { totpURI } = (await enable.json()) as { totpURI: string };
    const secret = new URL(totpURI).searchParams.get("secret")!;
    expect((await c.call("/two-factor/verify-totp", { headers: bearer, body: { code: totp(secret) } })).status).toBe(200);

    // New sign-in: password alone is not enough.
    const first = await c.call("/sign-in/email", { headers: mobile, body: { email, password: PASSWORD } });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBe(true);
    expect(first.headers.get("set-auth-token")).toBeNull();

    // The app sends the cookies it was given back with the code.
    const cookie = first.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const wrong = await c.call("/two-factor/verify-totp", { headers: { ...mobile, cookie }, body: { code: "000000" } });
    expect(wrong.status).toBe(401);
    const second = await c.call("/two-factor/verify-totp", { headers: { ...mobile, cookie }, body: { code: totp(secret) } });
    expect(second.status).toBe(200);
    const newToken = second.headers.get("set-auth-token");
    expect(newToken).toBeTruthy();
    const session = await c.call("/get-session", { headers: { authorization: `Bearer ${newToken}` } });
    expect(((await session.json()) as { user?: { email: string } }).user?.email).toBe(email);
  });

  it("does not reveal whether an email is registered", async () => {
    const c = client(auth);
    const email = uniqueEmail();
    await signUp(c, email);
    await verify(c, email);

    const wrongPassword = await c.call("/sign-in/email", { body: { email, password: "wrong password 123" } });
    const unknownUser = await c.call("/sign-in/email", { body: { email: uniqueEmail(), password: PASSWORD } });
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(await wrongPassword.json()).toEqual(await unknownUser.json());
  });

  it("rejects passwords found in breaches", async () => {
    // SHA-1("password") suffix with a non-zero count.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:9545824\r\n")));
    delete process.env.HIBP;
    try {
      const res = await signUp(client(auth), uniqueEmail(), { password: "password" });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { code?: string }).code).toBe("PASSWORD_COMPROMISED");
    } finally {
      process.env.HIBP = "off";
      vi.unstubAllGlobals();
    }
  });

  it("rejects short passwords", async () => {
    const res = await signUp(client(auth), uniqueEmail(), { password: "short" });
    expect(res.status).toBe(400);
  });

  it("resets the password and revokes existing sessions", async () => {
    const c = client(auth);
    const email = uniqueEmail();
    await signUp(c, email);
    await verify(c, email);
    const signIn = await c.call("/sign-in/email", { body: { email, password: PASSWORD } });
    const oldToken = signIn.headers.get("set-auth-token")!;

    const request = await c.call("/request-password-reset", { body: { email, redirectTo: "/reset-password" } });
    expect(request.status).toBe(200);
    const link = lastLinkTo(email, "/reset-password");
    const resetToken = new URL(link).pathname.split("/").pop()!;

    const newPassword = "a brand new passphrase";
    const reset = await c.call("/reset-password", { body: { token: resetToken, newPassword } });
    expect(reset.status).toBe(200);

    // Token is single use.
    const reuse = await c.call("/reset-password", { body: { token: resetToken, newPassword: "another passphrase 1" } });
    expect(reuse.status).toBe(400);

    const oldSession = await c.call("/get-session", { headers: { authorization: `Bearer ${oldToken}` } });
    expect(await oldSession.json()).toBeNull();

    expect((await c.call("/sign-in/email", { body: { email, password: PASSWORD } })).status).toBe(401);
    expect((await c.call("/sign-in/email", { body: { email, password: newPassword } })).status).toBe(200);
    expect(devOutbox.some((m) => m.to === email && m.subject.includes("password was changed"))).toBe(true);
  });

  it("changes the password, lists sessions and revokes the others", async () => {
    const c = client(auth);
    const email = uniqueEmail();
    await signUp(c, email);
    await verify(c, email);
    const signInAs = async (password: string) =>
      (await c.call("/sign-in/email", { body: { email, password } })).headers.get("set-auth-token")!;
    const phone = await signInAs(PASSWORD);
    const laptop = await signInAs(PASSWORD);
    const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

    const sessions = (await (await c.call("/list-sessions", { headers: bearer(laptop) })).json()) as unknown[];
    expect(sessions.length).toBeGreaterThanOrEqual(2);

    const wrong = await c.call("/change-password", {
      headers: bearer(laptop),
      body: { currentPassword: "not my password", newPassword: "a fresh passphrase 9" },
    });
    expect(wrong.status).toBe(400);

    const changed = await c.call("/change-password", {
      headers: bearer(laptop),
      body: { currentPassword: PASSWORD, newPassword: "a fresh passphrase 9", revokeOtherSessions: true },
    });
    expect(changed.status).toBe(200);
    expect(await (await c.call("/get-session", { headers: bearer(phone) })).json()).toBeNull();
    expect(devOutbox.some((m) => m.to === email && m.subject.includes("password was changed"))).toBe(true);
  });

  it("requires a valid, unused invitation in invite mode", async () => {
    process.env.REGISTRATION_MODE = "invite";
    try {
      const c = client(auth);
      expect((await signUp(c, uniqueEmail())).status).toBe(400);
      expect((await signUp(c, uniqueEmail(), { inviteCode: "NOT-A-CODE" })).status).toBe(400);

      const code = await createInvitation(db);
      const first = uniqueEmail();
      expect((await signUp(c, first, { inviteCode: code })).status).toBe(200);
      expect((await signUp(c, uniqueEmail(), { inviteCode: code })).status).toBe(400);

      const reserved = await createInvitation(db, { email: "someone-else@example.test" });
      expect((await signUp(c, uniqueEmail(), { inviteCode: reserved })).status).toBe(400);

      // Fresh client: the five sign-ups above used this IP's sign-up allowance.
      const c2 = client(auth);
      const rejected = await signUp(c2, uniqueEmail());
      expect(((await rejected.json()) as { code?: string }).code).toBe("INVITATION_REQUIRED");

      process.env.REGISTRATION_MODE = "closed";
      const closed = await signUp(c2, uniqueEmail(), { inviteCode: await createInvitation(db) });
      expect(((await closed.json()) as { code?: string }).code).toBe("REGISTRATION_CLOSED");
    } finally {
      delete process.env.REGISTRATION_MODE;
    }
  });

  it("rate limits repeated sign-in attempts", async () => {
    const c = client(auth);
    const email = uniqueEmail();
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      statuses.push((await c.call("/sign-in/email", { body: { email, password: "wrong password 123" } })).status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
