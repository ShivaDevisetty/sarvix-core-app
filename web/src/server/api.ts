import "server-only";
import type { z } from "zod";
import type { ApiError } from "@/contract/common";

const NO_STORE = { "Cache-Control": "no-store" };

export function json<T>(body: T, init: { status?: number; headers?: Record<string, string> } = {}) {
  return Response.json(body, { status: init.status ?? 200, headers: { ...NO_STORE, ...init.headers } });
}

export function apiError(status: number, code: string, message: string) {
  const body: ApiError = { error: { code, message } };
  return json(body, { status });
}

export function validationError(error: z.ZodError) {
  const first = error.issues[0];
  const path = first?.path.join(".") || "body";
  return apiError(400, "validation_failed", `${path}: ${first?.message ?? "invalid"}`);
}

/** Parses a JSON body, returning undefined when it is not valid JSON. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/**
 * Cookie-authenticated writes must come from our own origin (CSRF defence in
 * addition to SameSite=Lax cookies). Bearer-token clients (Flutter) are exempt:
 * a browser never attaches that header on its own.
 */
export function isTrustedWrite(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  if (request.headers.get("authorization")?.startsWith("Bearer ")) return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = [
    new URL(request.url).origin,
    process.env.BETTER_AUTH_URL,
    ...(process.env.TRUSTED_ORIGINS ?? "").split(","),
  ].filter(Boolean);
  return allowed.includes(origin);
}

/** Thrown inside route handlers; turned into an ApiError response. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = "Item") => new HttpError(404, "not_found", `${what} not found`);

/** Validates data against a schema or throws a 400 HttpError. */
export function parseWith<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const first = result.error.issues[0];
  const path = first?.path.join(".") || "body";
  throw new HttpError(400, "validation_failed", `${path}: ${first?.message ?? "invalid"}`);
}
