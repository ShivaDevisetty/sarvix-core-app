import { afterEach, describe, expect, it } from "vitest";
import { base64url, open, pkceChallenge, seal } from "./crypto";
import { parseRange } from "./drivers/dev";

describe("storage token sealing", () => {
  it("round-trips and never repeats ciphertext", async () => {
    const a = await seal("refresh-token-value");
    const b = await seal("refresh-token-value");
    expect(a).not.toBe(b);
    expect(a).not.toContain("refresh");
    expect(await open(a)).toBe("refresh-token-value");
  });

  it("rejects tampered values", async () => {
    const sealed = await seal("secret");
    const tampered = sealed.slice(0, -2) + (sealed.endsWith("A") ? "BB" : "AA");
    await expect(open(tampered)).rejects.toThrow();
  });

  it("makes RFC 7636 S256 challenges", async () => {
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});

describe("range parsing", () => {
  it("handles open, closed and suffix ranges", () => {
    expect(parseRange("bytes=0-3", 10)).toEqual({ start: 0, end: 3 });
    expect(parseRange("bytes=4-", 10)).toEqual({ start: 4, end: 9 });
    expect(parseRange("bytes=-2", 10)).toEqual({ start: 8, end: 9 });
    expect(parseRange("bytes=5-100", 10)).toEqual({ start: 5, end: 9 });
    expect(parseRange("bytes=12-14", 10)).toBeNull();
    expect(parseRange("items=0-1", 10)).toBeNull();
  });
});

const key = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const saved = { key: process.env.STORAGE_TOKEN_KEY, old: process.env.STORAGE_TOKEN_KEY_OLD };
afterEach(() => {
  process.env.STORAGE_TOKEN_KEY = saved.key;
  process.env.STORAGE_TOKEN_KEY_OLD = saved.old;
  if (saved.key === undefined) delete process.env.STORAGE_TOKEN_KEY;
  if (saved.old === undefined) delete process.env.STORAGE_TOKEN_KEY_OLD;
});

describe("storage key rotation", () => {
  it("opens values sealed with the old key while rotating, and seals with the new one", async () => {
    const oldKey = key();
    const newKey = key();
    process.env.STORAGE_TOKEN_KEY = oldKey;
    const before = await seal("refresh-token");

    process.env.STORAGE_TOKEN_KEY = newKey;
    delete process.env.STORAGE_TOKEN_KEY_OLD;
    await expect(open(before)).rejects.toThrow();

    process.env.STORAGE_TOKEN_KEY_OLD = oldKey;
    expect(await open(before)).toBe("refresh-token");
    const after = await seal(await open(before));

    delete process.env.STORAGE_TOKEN_KEY_OLD;
    expect(await open(after)).toBe("refresh-token");
  });
});
