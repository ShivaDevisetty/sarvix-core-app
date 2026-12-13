import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

/**
 * Fast, optimistic redirect for signed-out visitors. It only checks that a
 * session cookie exists; every page and API route still verifies the session
 * against the database.
 */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) {
    const res = NextResponse.next();
    if (/^\/(vault|ids)(\/|$)/.test(request.nextUrl.pathname)) res.headers.set("Content-Security-Policy", vaultCsp());
    return res;
  }
  const url = new URL("/auth/sign-in", request.url);
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/home/:path*", "/notes/:path*", "/cashflow/:path*", "/wealth/:path*", "/vault/:path*", "/ids/:path*", "/menu/:path*", "/settings/:path*", "/onboarding/:path*", "/todo/:path*", "/calendar/:path*", "/notifications/:path*", "/search/:path*", "/files/:path*"],
};

/**
 * Strict policy for the Vault and My IDs, where decrypted secrets live in the
 * page: data can only go back to Sarvix (plus the breach-check range API),
 * the page cannot be framed, and plug-ins are off. Scripts stay 'unsafe-inline'
 * because Next.js streams inline scripts; WebAssembly is allowed for Argon2
 * and on-device OCR.
 */
function vaultCsp() {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' https://api.pwnedpasswords.com${dev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
