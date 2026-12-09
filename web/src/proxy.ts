import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

/**
 * Fast, optimistic redirect for signed-out visitors. It only checks that a
 * session cookie exists; every page and API route still verifies the session
 * against the database.
 */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  const url = new URL("/auth/sign-in", request.url);
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/home/:path*", "/notes/:path*", "/cashflow/:path*", "/vault/:path*", "/menu/:path*", "/settings/:path*", "/onboarding/:path*", "/todo/:path*", "/calendar/:path*", "/notifications/:path*", "/search/:path*", "/files/:path*"],
};
