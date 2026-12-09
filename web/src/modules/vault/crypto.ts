/**
 * Vault cryptography (docs/adr/0014-vault-and-my-ids.md). Runs on the
 * device only: in the browser, and in tests under Node. The server never
 * imports this module; it sees envelopes and SHA-256 hashes of auth keys.
 *
 * mobile/lib/modules/vault/crypto.dart implements the same functions; both
 * run contract/test-vectors/vault.json, so a change here needs a matching
 * change there and new vectors.
 */
import { argon2id } from "hash-wasm";

export type KdfParams = { alg: "argon2id"; memoryKiB: number; iterations: number; parallelism: number };

/** OWASP's Argon2id option of 46 MiB, one pass. Stored per vault so it can be raised. */
export const DEFAULT_KDF: KdfParams = { alg: "argon2id", memoryKiB: 47104, iterations: 1, parallelism: 1 };

export const ENVELOPE_PREFIX = "sxv1";
/** First bytes of an encrypted attachment or backup file. */
export const FILE_MAGIC = new Uint8Array([0x53, 0x58, 0x56, 0x31]); // "SXV1"

export class VaultCryptoError extends Error {
  constructor(message = "Could not decrypt: wrong password or damaged data.") {
    super(message);
    this.name = "VaultCryptoError";
  }
}

const subtle = () => globalThis.crypto.subtle;
const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder("utf-8", { fatal: true });

export const encodeText = (text: string) => utf8.encode(text.normalize("NFC"));
export const decodeText = (bytes: Uint8Array) => fromUtf8.decode(bytes);

export function randomBytes(length: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

// --- base64url (no padding) ------------------------------------------------

export function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new VaultCryptoError("Malformed data.");
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

// --- key derivation --------------------------------------------------------

/** Argon2id(password, salt) → 32-byte key-encryption key. Passwords are NFC-normalised UTF-8. */
export async function deriveKek(password: string, salt: Uint8Array, params: KdfParams = DEFAULT_KDF): Promise<Uint8Array> {
  return argon2id({
    password: encodeText(password),
    salt,
    parallelism: params.parallelism,
    iterations: params.iterations,
    memorySize: params.memoryKiB,
    hashLength: 32,
    outputType: "binary",
  });
}

/** HKDF-SHA-256 with a zero salt, 32-byte output. */
export async function hkdf(ikm: Uint8Array, info: string): Promise<Uint8Array> {
  const key = await subtle().importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  const bits = await subtle().deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: utf8.encode(info) }, key, 256);
  return new Uint8Array(bits);
}

/**
 * Splits a key-encryption key into a wrap key (never leaves the device) and
 * an auth key (sent to the server, which stores only its SHA-256).
 */
export async function splitKek(kek: Uint8Array): Promise<{ wrapKey: Uint8Array; authKey: Uint8Array }> {
  return { wrapKey: await hkdf(kek, "sarvix-vault-wrap"), authKey: await hkdf(kek, "sarvix-vault-auth") };
}

/** Key from the 256-bit recovery key (already high-entropy, so no Argon2). */
export const recoveryWrapKey = (recovery: Uint8Array) => hkdf(recovery, "sarvix-vault-recovery");

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await subtle().digest("SHA-256", bytes as BufferSource));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

// --- authenticated encryption ---------------------------------------------

async function aesKey(raw: Uint8Array) {
  if (raw.length !== 32) throw new VaultCryptoError("Keys must be 32 bytes.");
  return subtle().importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/**
 * AES-256-GCM. `aad` binds the ciphertext to its place (for example
 * `item:<id>|secret`) so it cannot be moved to another record or field.
 */
export async function encrypt(key: Uint8Array, plaintext: Uint8Array, aad: string, iv = randomBytes(12)): Promise<{ iv: Uint8Array; ct: Uint8Array }> {
  const ct = await subtle().encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: utf8.encode(aad) }, await aesKey(key), plaintext as BufferSource);
  return { iv, ct: new Uint8Array(ct) };
}

export async function decrypt(key: Uint8Array, iv: Uint8Array, ct: Uint8Array, aad: string): Promise<Uint8Array> {
  try {
    const pt = await subtle().decrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: utf8.encode(aad) }, await aesKey(key), ct as BufferSource);
    return new Uint8Array(pt);
  } catch {
    throw new VaultCryptoError();
  }
}

/** `sxv1.<iv>.<ciphertext>` (base64url). */
export async function seal(key: Uint8Array, plaintext: Uint8Array, aad: string, iv?: Uint8Array): Promise<string> {
  const out = await encrypt(key, plaintext, aad, iv);
  return `${ENVELOPE_PREFIX}.${toB64(out.iv)}.${toB64(out.ct)}`;
}

export async function open(key: Uint8Array, envelope: string, aad: string): Promise<Uint8Array> {
  const parts = envelope.split(".");
  if (parts.length !== 3 || parts[0] !== ENVELOPE_PREFIX) throw new VaultCryptoError("Unsupported data format.");
  const iv = fromB64(parts[1]);
  if (iv.length !== 12) throw new VaultCryptoError("Malformed data.");
  return decrypt(key, iv, fromB64(parts[2]), aad);
}

export const sealJson = (key: Uint8Array, value: unknown, aad: string) => seal(key, encodeText(JSON.stringify(value)), aad);
export async function openJson<T>(key: Uint8Array, envelope: string, aad: string): Promise<T> {
  return JSON.parse(decodeText(await open(key, envelope, aad))) as T;
}

/** Binary form for files: "SXV1" + iv (12) + ciphertext. */
export async function sealFile(key: Uint8Array, plaintext: Uint8Array, aad: string): Promise<Uint8Array> {
  const { iv, ct } = await encrypt(key, plaintext, aad);
  const out = new Uint8Array(4 + 12 + ct.length);
  out.set(FILE_MAGIC, 0);
  out.set(iv, 4);
  out.set(ct, 16);
  return out;
}

export async function openFile(key: Uint8Array, data: Uint8Array, aad: string): Promise<Uint8Array> {
  if (data.length < 16 + 16 || FILE_MAGIC.some((b, i) => data[i] !== b)) throw new VaultCryptoError("Not an encrypted Sarvix file.");
  return decrypt(key, data.subarray(4, 16), data.subarray(16), aad);
}

// --- recovery key ----------------------------------------------------------

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** 32 bytes → 52 base32 characters in groups of four, e.g. `ABCD-EFGH-…`. */
export function formatRecoveryKey(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g)!.join("-");
}

/** Accepts any case, spaces and dashes. Throws for anything that is not a full key. */
export function parseRecoveryKey(text: string): Uint8Array {
  const clean = text.toUpperCase().replace(/[\s-]/g, "");
  if (clean.length !== 52 || [...clean].some((c) => !B32.includes(c))) throw new VaultCryptoError("That is not a valid recovery key.");
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const c of clean) {
    value = (value << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out.slice(0, 32));
}

// --- additional-data labels (shared with Flutter) --------------------------

export const AAD = {
  browseByMaster: "vault|browse|master",
  secretByView: "vault|secret|view",
  browseByRecovery: "vault|browse|recovery",
  secretByRecovery: "vault|secret|recovery",
  browseByDevice: (deviceId: string) => `vault|browse|device:${deviceId}`,
  itemBrowse: (id: string) => `item:${id}|browse`,
  itemSecret: (id: string) => `item:${id}|secret`,
  idBrowse: (id: string) => `id:${id}|browse`,
  idSecret: (id: string) => `id:${id}|secret`,
  collection: (id: string) => `collection:${id}|name`,
  fileKey: (id: string) => `file:${id}|key`,
  fileBody: (id: string) => `file:${id}|body`,
  backup: "vault|backup",
} as const;
