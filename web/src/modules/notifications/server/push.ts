import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Push delivery (docs/adr/0012).
 * - Web push carries no payload: the service worker fetches the newest
 *   notification itself, so reminder text never passes through the browser
 *   vendor's push service. Only a VAPID-signed empty POST is needed.
 * - Mobile uses Firebase Cloud Messaging HTTP v1, which needs the title and
 *   body to show a notification while the app is closed.
 * Both switch on when their keys are set; without keys, reminders still
 * appear in the in-app notification center.
 */

export type PushMessage = { title: string; body: string; link: string; notificationId: string };

const b64url = {
  encode(bytes: ArrayBuffer | Uint8Array) {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = "";
    for (const byte of data) s += String.fromCharCode(byte);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(text: string) {
    const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};
const encodeJson = (value: unknown) => b64url.encode(new TextEncoder().encode(JSON.stringify(value)));

// --- Web push (VAPID, RFC 8292) ---------------------------------------------

export function webPushConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return undefined;
  const subject = process.env.VAPID_SUBJECT || process.env.BETTER_AUTH_URL || "mailto:admin@localhost";
  return { publicKey, privateKey, subject };
}

/** Signed VAPID JWT for one push service origin. */
export async function vapidJwt(audience: string, config: { publicKey: string; privateKey: string; subject: string }, now = Date.now()) {
  const pub = b64url.decode(config.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY must be an uncompressed P-256 point");
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", d: config.privateKey, x: b64url.encode(pub.slice(1, 33)), y: b64url.encode(pub.slice(33, 65)), ext: true },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const unsigned = `${encodeJson({ typ: "JWT", alg: "ES256" })}.${encodeJson({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: config.subject })}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64url.encode(signature)}`;
}

/** Generates a VAPID key pair (base64url public point and private scalar). */
export async function generateVapidKeys() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { publicKey: b64url.encode(raw), privateKey: jwk.d! };
}

type Outcome = "sent" | "gone" | "failed";

async function sendWebPush(endpoint: string, fetchImpl: typeof fetch): Promise<Outcome> {
  const config = webPushConfig();
  if (!config) return "failed";
  const jwt = await vapidJwt(new URL(endpoint).origin, config);
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: { TTL: "86400", Urgency: "high", Authorization: `vapid t=${jwt}, k=${config.publicKey}`, "Content-Length": "0" },
  });
  if (res.status === 404 || res.status === 410) return "gone";
  return res.ok ? "sent" : "failed";
}

// --- Firebase Cloud Messaging (HTTP v1) -------------------------------------

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

export function fcmConfig(): ServiceAccount | undefined {
  const raw = process.env.FCM_SERVICE_ACCOUNT;
  if (!raw) return undefined;
  const parsed = JSON.parse(raw) as ServiceAccount;
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) throw new Error("FCM_SERVICE_ACCOUNT is missing fields");
  return parsed;
}

let cachedToken: { value: string; expires: number; email: string } | undefined;

async function fcmAccessToken(account: ServiceAccount, fetchImpl: typeof fetch, now = Date.now()) {
  if (cachedToken && cachedToken.email === account.client_email && cachedToken.expires > now + 60_000) return cachedToken.value;
  const pem = account.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const iat = Math.floor(now / 1000);
  const unsigned = `${encodeJson({ alg: "RS256", typ: "JWT" })}.${encodeJson({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat,
    exp: iat + 3600,
  })}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url.encode(signature)}` }),
  });
  if (!res.ok) throw new Error(`FCM token request failed: ${res.status}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: body.access_token, expires: now + body.expires_in * 1000, email: account.client_email };
  return body.access_token;
}

async function sendFcm(token: string, message: PushMessage, fetchImpl: typeof fetch): Promise<Outcome> {
  const account = fcmConfig();
  if (!account) return "failed";
  const accessToken = await fcmAccessToken(account, fetchImpl);
  const res = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: message.title, body: message.body },
        data: { link: message.link, notificationId: message.notificationId },
        android: { priority: "high" },
        apns: { headers: { "apns-priority": "10" } },
      },
    }),
  });
  if (res.ok) return "sent";
  const text = await res.text();
  return res.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text) ? "gone" : "failed";
}

// --- Delivery ---------------------------------------------------------------

/** Sends a message to every device of a user; returns how many accepted it. */
export async function sendPush(db: PrismaClient, userId: string, message: PushMessage, fetchImpl: typeof fetch = fetch): Promise<number> {
  const subscriptions = await db.pushSubscription.findMany({ where: { userId } });
  let delivered = 0;
  for (const sub of subscriptions) {
    let outcome: Outcome;
    try {
      outcome = sub.kind === "web" ? await sendWebPush(sub.endpoint, fetchImpl) : await sendFcm(sub.endpoint, message, fetchImpl);
    } catch (error) {
      console.warn(`[push] ${sub.kind} delivery failed`, error instanceof Error ? error.message : error);
      outcome = "failed";
    }
    if (outcome === "sent") {
      delivered++;
      await db.pushSubscription.update({ where: { id: sub.id }, data: { lastSuccessAt: new Date(), failureCount: 0 } });
    } else if (outcome === "gone" || sub.failureCount >= 9) {
      await db.pushSubscription.delete({ where: { id: sub.id } });
    } else {
      await db.pushSubscription.update({ where: { id: sub.id }, data: { failureCount: { increment: 1 } } });
    }
  }
  return delivered;
}
