import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AAD,
  VaultCryptoError,
  deriveKek,
  formatRecoveryKey,
  fromB64,
  hkdf,
  open,
  openFile,
  parseRecoveryKey,
  randomBytes,
  recoveryWrapKey,
  seal,
  sealFile,
  splitKek,
  type KdfParams,
} from "./crypto";

type Vectors = {
  kdf: { password: string; salt: string; params: KdfParams; kek: string; wrapKey: string; authKey: string }[];
  hkdf: { ikm: string; info: string; okm: string };
  envelopes: { key: string; iv: string; aad: string; plaintext: string; envelope: string }[];
  recovery: { bytes: string; text: string; wrapKey: string };
};

const vectors = JSON.parse(readFileSync(resolve(__dirname, "../../../../contract/test-vectors/vault.json"), "utf8")) as Vectors;
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));

describe("vault crypto vectors", () => {
  it.each(vectors.kdf)("derives keys for %#", async (v) => {
    const kek = await deriveKek(v.password, fromB64(v.salt), v.params);
    expect(hex(kek)).toBe(v.kek);
    const { wrapKey, authKey } = await splitKek(kek);
    expect(hex(wrapKey)).toBe(v.wrapKey);
    expect(hex(authKey)).toBe(v.authKey);
  });

  it("normalises passwords to NFC", () => {
    expect(vectors.kdf[1].kek).toBe(vectors.kdf[2].kek);
  });

  it("matches HKDF", async () => {
    expect(hex(await hkdf(unhex(vectors.hkdf.ikm), vectors.hkdf.info))).toBe(vectors.hkdf.okm);
  });

  it.each(vectors.envelopes)("seals and opens envelope %#", async (v) => {
    const key = unhex(v.key);
    expect(await seal(key, new TextEncoder().encode(v.plaintext), v.aad, fromB64(v.iv))).toBe(v.envelope);
    expect(new TextDecoder().decode(await open(key, v.envelope, v.aad))).toBe(v.plaintext);
  });

  it("formats and parses the recovery key", async () => {
    const bytes = unhex(vectors.recovery.bytes);
    expect(formatRecoveryKey(bytes)).toBe(vectors.recovery.text);
    expect(hex(parseRecoveryKey(vectors.recovery.text.toLowerCase().replace(/-/g, " ")))).toBe(vectors.recovery.bytes);
    expect(hex(await recoveryWrapKey(bytes))).toBe(vectors.recovery.wrapKey);
  });
});

describe("vault crypto failures", () => {
  const key = randomBytes(32);

  it("rejects tampered ciphertext", async () => {
    const env = await seal(key, new TextEncoder().encode("secret"), AAD.itemSecret("a"));
    const [p, iv, ct] = env.split(".");
    const flipped = ct.slice(0, -2) + (ct.at(-2) === "A" ? "B" : "A") + ct.at(-1);
    await expect(open(key, `${p}.${iv}.${flipped}`, AAD.itemSecret("a"))).rejects.toBeInstanceOf(VaultCryptoError);
  });

  it("rejects ciphertext moved to another record or field", async () => {
    const env = await seal(key, new TextEncoder().encode("secret"), AAD.itemSecret("a"));
    await expect(open(key, env, AAD.itemSecret("b"))).rejects.toBeInstanceOf(VaultCryptoError);
    await expect(open(key, env, AAD.itemBrowse("a"))).rejects.toBeInstanceOf(VaultCryptoError);
  });

  it("rejects the wrong key", async () => {
    const env = await seal(key, new TextEncoder().encode("secret"), AAD.backup);
    await expect(open(randomBytes(32), env, AAD.backup)).rejects.toBeInstanceOf(VaultCryptoError);
  });

  it("rejects unknown formats", async () => {
    await expect(open(key, "sxv0.AAAA.BBBB", AAD.backup)).rejects.toThrow("Unsupported");
  });

  it("round-trips files and rejects tampering", async () => {
    const body = randomBytes(1000);
    const sealed = await sealFile(key, body, AAD.fileBody("f"));
    expect(await openFile(key, sealed, AAD.fileBody("f"))).toEqual(body);
    sealed[sealed.length - 1] ^= 1;
    await expect(openFile(key, sealed, AAD.fileBody("f"))).rejects.toBeInstanceOf(VaultCryptoError);
  });

  it("rejects malformed recovery keys", () => {
    expect(() => parseRecoveryKey("ABCD-EFGH")).toThrow(VaultCryptoError);
    expect(() => parseRecoveryKey("1".repeat(52))).toThrow(VaultCryptoError);
  });
});
