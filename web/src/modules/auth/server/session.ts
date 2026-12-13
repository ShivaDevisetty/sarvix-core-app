import "server-only";
import { headers } from "next/headers";
import { apiError, isTrustedWrite } from "@/server/api";
import { getAuth } from "./auth";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  twoFactorEnabled?: boolean | null;
  createdAt: Date;
};

/** Session for a server component or action (cookie based). */
export async function currentSession() {
  const requestHeaders = await headers(); // read first: prerendering stops here
  return getAuth().api.getSession({ headers: requestHeaders });
}

/**
 * Resolves the signed-in user for an API route from the session cookie or a
 * bearer token. Returns a ready error Response when the request is not
 * allowed, so routes can `if (result instanceof Response) return result`.
 */
export async function requireApiUser(request: Request): Promise<SessionUser | Response> {
  if (!isTrustedWrite(request)) return apiError(403, "untrusted_origin", "Request origin is not allowed");
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return apiError(401, "unauthenticated", "Sign in to continue");
  return session.user as SessionUser;
}
