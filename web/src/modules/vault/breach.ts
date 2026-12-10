/**
 * Breached-password check with the Have I Been Pwned range API
 * (k-anonymity): only the first five characters of the SHA-1 hash leave the
 * device, straight to HIBP, never to Sarvix. Responses are padded so their
 * size gives nothing away.
 */

export const HIBP_RANGE = "https://api.pwnedpasswords.com/range/";

async function sha1Hex(text: string) {
  const digest = await globalThis.crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Parses a range response into suffix → count. Padding rows have a count of 0. */
export function parseRange(body: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const line of body.split(/\r?\n/)) {
    const [suffix, count] = line.trim().split(":");
    if (suffix && count) map.set(suffix.toUpperCase(), Number(count));
  }
  return map;
}

export class BreachChecker {
  private cache = new Map<string, Map<string, number>>();

  constructor(private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}

  /** Times the password appears in known breaches; null when the service cannot be reached. */
  async count(password: string): Promise<number | null> {
    if (!password) return 0;
    const hash = await sha1Hex(password);
    const prefix = hash.slice(0, 5);
    let range = this.cache.get(prefix);
    if (!range) {
      try {
        const res = await this.fetcher(HIBP_RANGE + prefix, { headers: { "Add-Padding": "true" }, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!res.ok) return null;
        range = parseRange(await res.text());
        this.cache.set(prefix, range);
      } catch {
        return null;
      }
    }
    return range.get(hash.slice(5)) ?? 0;
  }
}
