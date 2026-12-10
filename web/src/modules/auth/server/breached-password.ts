import "server-only";

/**
 * Have I Been Pwned "Pwned Passwords" range check (k-anonymity: only the
 * first 5 hex characters of the SHA-1 hash leave the server).
 *
 * Returns true when the password is known to be breached, false when it is
 * not, and undefined when the service could not be reached. Callers let the
 * request through on undefined so an outage never blocks sign-up or
 * password changes.
 */
export async function isBreachedPassword(password: string, timeoutMs = 3000): Promise<boolean | undefined> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  try {
    const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": "Sarvix-Core-Password-Check" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const body = await response.text();
    return body.split(/\r?\n/).some((line) => {
      const [candidate, count] = line.split(":");
      return candidate === suffix && Number(count) > 0;
    });
  } catch (error) {
    console.warn("[auth] breached-password check unavailable; allowing password", (error as Error).message);
    return undefined;
  }
}
