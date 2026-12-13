/**
 * The header that carries the visitor's IP address, used for sign-in rate
 * limits and the device list. In production only the host's own header is
 * trusted: Cloudflare sets `cf-connecting-ip`, Vercel (the free test site,
 * docs/adr/0002) sets `x-vercel-forwarded-for`. X-Forwarded-For can be forged
 * and is used for local runs and tests only.
 *
 * On Vercel, `VERCEL` exists at runtime only when system environment variables
 * are exposed; scripts/vercel-build.mjs refuses to build without them.
 */
export function clientIpHeaders(env: Partial<Record<string, string>> = process.env): string[] {
  if (env.APP_ENV !== "production") return ["x-forwarded-for"];
  return env.VERCEL === "1" ? ["x-vercel-forwarded-for"] : ["cf-connecting-ip"];
}
