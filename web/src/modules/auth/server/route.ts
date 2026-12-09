import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { apiError, HttpError, json } from "@/server/api";
import { requireDb } from "@/server/db";
import { requireApiUser, type SessionUser } from "./session";

export type RouteContext<P> = {
  request: Request;
  url: URL;
  user: SessionUser;
  db: PrismaClient;
  params: P;
};

/**
 * Wraps an API route handler that needs a signed-in user. The handler may
 * return a Response, or any value to send as JSON. HttpErrors become
 * ApiError responses.
 */
export function authedRoute<P extends Record<string, string> = Record<string, never>>(
  handler: (ctx: RouteContext<P>) => Promise<unknown>,
) {
  return async (request: Request, context: { params: Promise<P> }): Promise<Response> => {
    const user = await requireApiUser(request);
    if (user instanceof Response) return user;
    try {
      const result = await handler({
        request,
        url: new URL(request.url),
        user,
        db: requireDb(),
        params: await context.params,
      });
      if (result instanceof Response) return result;
      return json(result ?? { ok: true });
    } catch (error) {
      if (error instanceof HttpError) return apiError(error.status, error.code, error.message);
      throw error;
    }
  };
}
