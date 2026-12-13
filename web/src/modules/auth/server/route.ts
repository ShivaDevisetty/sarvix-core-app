import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { apiError, HttpError, json } from "@/server/api";
import { requireDb } from "@/server/db";
import { bumpSync, claimOp, isIdClash, modulesForPath, readOpId, runInScope, settleOp } from "@/server/sync";
import { accessGate } from "@/modules/membership/server/membership";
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
 *
 * Writes also get the offline sync behaviour (docs/adr/0006): an
 * Idempotency-Key makes a replay return the first response, If-Match is
 * checked by `checkVersion`, and a successful write moves the module's change
 * counter.
 */
export function authedRoute<P extends Record<string, string> = Record<string, never>>(
  handler: (ctx: RouteContext<P>) => Promise<unknown>,
) {
  return async (request: Request, context: { params: Promise<P> }): Promise<Response> => {
    const user = await requireApiUser(request);
    if (user instanceof Response) return user;
    const db = requireDb();
    const url = new URL(request.url);
    const write = request.method !== "GET" && request.method !== "HEAD";
    // Disabled accounts and plan entitlements (docs/adr/0017).
    const gate = await accessGate(db, user.id, url.pathname, request.method);
    if (gate) return gate;

    let opId: string | null = null;
    try {
      opId = write ? readOpId(request) : null;
    } catch (error) {
      if (error instanceof HttpError) return apiError(error.status, error.code, error.message);
      throw error;
    }
    if (opId) {
      const replay = await claimOp(db, user.id, opId);
      if (replay) return replay;
    }

    let response: Response | null = null;
    try {
      response = await runInScope(request, async () => {
        try {
          const result = await handler({ request, url, user, db, params: await context.params });
          if (result instanceof Response) return result;
          return json(result ?? { ok: true });
        } catch (error) {
          if (error instanceof HttpError) return apiError(error.status, error.code, error.message);
          if (isIdClash(error)) return apiError(409, "duplicate", "This already exists");
          throw error;
        }
      });
      if (write && response.status < 400) await bumpSync(db, user.id, modulesForPath(url.pathname));
      return response;
    } finally {
      if (opId) await settleOp(db, user.id, opId, response);
    }
  };
}
