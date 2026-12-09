import "server-only";

/**
 * AES-256-GCM for provider tokens at rest. The key is STORAGE_TOKEN_KEY
 * (32 random bytes, base64url). Outside production a key derived from
 * BETTER_AUTH_SECRET is used when it is unset, so local development and the
 * dev provider need no extra setup.
 *
 * Rotation (docs/adr/0019): set the new key as STORAGE_TOKEN_KEY and the old
 * one as STORAGE_TOKEN_KEY_OLD. Values sealed with either open; new values are
 * sealed with the new key. `pnpm storage:rotate` re-seals every stored token,
 * after which STORAGE_TOKEN_KEY_OLD is removed.
 */

const b64 = {
  encode(bytes: Uint8Array) {
    let s = "";
    for (const byte of bytes) s += String.fromCharCode(byte);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(text: string) {
    const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

export function hasTokenKey() {
  return Boolean(process.env.STORAGE_TOKEN_KEY) || process.env.APP_ENV !== "production";
}

let cached: { source: string; key: Promise<CryptoKey> } | undefined;
let cachedOld: { source: string; key: Promise<CryptoKey> } | undefined;

const importKey = (encoded: string) =>
  Promise.resolve(b64.decode(encoded)).then((bytes) => {
    if (bytes.length !== 32) throw new Error("STORAGE_TOKEN_KEY must be 32 bytes, base64url encoded");
    return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  });

function oldTokenKey(): Promise<CryptoKey> | null {
  const old = process.env.STORAGE_TOKEN_KEY_OLD;
  if (!old) return null;
  if (cachedOld?.source !== old) cachedOld = { source: old, key: importKey(old) };
  return cachedOld.key;
}

function tokenKey(): Promise<CryptoKey> {
  const configured = process.env.STORAGE_TOKEN_KEY;
  if (!configured && process.env.APP_ENV === "production") throw new Error("STORAGE_TOKEN_KEY is not set");
  const source = configured || `dev:${process.env.BETTER_AUTH_SECRET ?? ""}`;
  if (cached?.source !== source) {
    const raw = configured
      ? Promise.resolve(b64.decode(configured))
      : crypto.subtle.digest("SHA-256", new TextEncoder().encode(source)).then((d) => new Uint8Array(d));
    const key = raw.then((bytes) => {
      if (bytes.length !== 32) throw new Error("STORAGE_TOKEN_KEY must be 32 bytes, base64url encoded");
      return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
    });
    cached = { source, key };
  }
  return cached.key;
}

/** Encrypts text to "v1.<iv>.<ciphertext>". */
export async function seal(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await tokenKey(), new TextEncoder().encode(plain));
  return `v1.${b64.encode(iv)}.${b64.encode(new Uint8Array(data))}`;
}

export async function open(sealed: string): Promise<string> {
  const [version, iv, data] = sealed.split(".");
  if (version !== "v1" || !iv || !data) throw new Error("Unrecognised sealed value");
  const params = { name: "AES-GCM", iv: b64.decode(iv) };
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt(params, await tokenKey(), b64.decode(data)));
  } catch (error) {
    const old = oldTokenKey();
    if (!old) throw error;
    return new TextDecoder().decode(await crypto.subtle.decrypt(params, await old, b64.decode(data)));
  }
}

export const base64url = b64;

/** Random URL-safe string with `bytes` bytes of entropy. */
export const randomToken = (bytes = 32) => b64.encode(crypto.getRandomValues(new Uint8Array(bytes)));

export async function pkceChallenge(verifier: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64.encode(new Uint8Array(digest));
}
