import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@/generated/prisma/client";
import { HttpError } from "@/server/api";

/**
 * Offline sync support (docs/adr/0006):
 * - Idempotency-Key: a replayed write returns the stored response.
 * - If-Match: an update or delete based on a stale copy gets 409 conflict.
 * - Client ids: records created offline keep the id the device gave them.
 * - Change counters: clients refresh a module's saved data when its counter moves.
 */

type Scope = { ifMatch: string | null };
const scope = new AsyncLocalStorage<Scope>();

export const runInScope = <T>(request: Request, fn: () => Promise<T>) =>
  scope.run({ ifMatch: readIfMatch(request) }, fn);

function readIfMatch(request: Request) {
  const raw = request.headers.get("if-match")?.trim();
  if (!raw || raw === "*") return null;
  return raw.replace(/^W\//, "").replace(/^"|"$/g, "");
}

/**
 * Rejects the write when the client based it on an older copy of the record.
 * Writes without If-Match (ordinary online edits) are not checked.
 */
export function checkVersion(current: { updatedAt: Date }) {
  const expected = scope.getStore()?.ifMatch;
  if (!expected) return;
  if (current.updatedAt.toISOString() !== expected) {
    throw new HttpError(409, "conflict", "This was changed on another device. Choose which version to keep");
  }
}

/** Ids a device may give a record it creates offline (cuid-like, lower-case). */
export const CLIENT_ID = /^c[a-z0-9]{20,31}$/;

/** Reads an optional client-generated `id` from a create body. */
export function clientId(body: unknown): string | undefined {
  const id = (body as { id?: unknown } | null)?.id;
  if (id === undefined || id === null) return undefined;
  if (typeof id !== "string" || !CLIENT_ID.test(id)) throw new HttpError(400, "validation_failed", "id: Invalid record id");
  return id;
}

/** Removes `id` from a create body before strict validation. */
export function withoutId(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const { id: _id, ...rest } = body as Record<string, unknown>;
  void _id;
  return rest;
}

/** True for a Prisma unique-constraint clash (P2002), shown as 409 duplicate. */
export function isIdClash(error: unknown) {
  const e = error as { code?: string } | null;
  return e?.code === "P2002";
}

// --- Change counters -------------------------------------------------------------

/** API path segment → module whose saved data it changes. */
const SEGMENT_MODULE: Record<string, string> = {
  notes: "notes",
  tasks: "todo",
  events: "calendar",
  calendars: "calendar",
  files: "files",
  storage: "files",
  vault: "vault",
  ids: "ids",
  fitness: "fitness",
  health: "fitness",
  travel: "travel",
  journey: "journey",
  cashflow: "cashflow",
  wealth: "wealth",
  me: "settings",
  notifications: "notifications",
  membership: "membership",
};

/** Writes in one module that also change another module's data. */
const ALSO_CHANGES: Record<string, string[]> = {
  notes: ["calendar"],
  todo: ["calendar"],
  vault: ["calendar"],
  ids: ["calendar", "files"],
  fitness: ["calendar"],
  travel: ["calendar", "files", "cashflow"],
  cashflow: ["calendar", "notifications", "travel", "wealth"],
  wealth: ["journey"],
  journey: ["todo", "calendar"],
  files: ["vault", "ids"],
  calendar: ["todo"],
};

export const SYNC_MODULES = [...new Set(Object.values(SEGMENT_MODULE))].sort();

export function modulesForPath(pathname: string): string[] {
  const segment = pathname.match(/^\/api\/v1\/([^/]+)/)?.[1];
  const mod = segment ? SEGMENT_MODULE[segment] : undefined;
  if (!mod) return [];
  return [mod, ...(ALSO_CHANGES[mod] ?? [])];
}

export async function bumpSync(db: PrismaClient, userId: string, modules: string[]) {
  if (modules.length === 0) return;
  await db.$executeRaw`
    INSERT INTO sync_counters ("userId", "module", "value", "updatedAt")
    SELECT ${userId}, m, 1, now() FROM unnest(${modules}::text[]) AS m
    ON CONFLICT ("userId", "module") DO UPDATE SET "value" = sync_counters."value" + 1, "updatedAt" = now()`;
}

export async function readCounters(db: PrismaClient, userId: string) {
  const rows = await db.syncCounter.findMany({ where: { userId } });
  return Object.fromEntries(rows.map((r) => [r.module, r.value])) as Record<string, number>;
}

// --- Idempotency -----------------------------------------------------------------

const OP_ID = /^[A-Za-z0-9_-]{8,64}$/;

export function readOpId(request: Request) {
  const key = request.headers.get("idempotency-key")?.trim();
  if (!key) return null;
  if (!OP_ID.test(key)) throw new HttpError(400, "validation_failed", "Idempotency-Key: Invalid key");
  return key;
}

/**
 * Claims an operation id. Returns the stored response of an earlier request
 * with the same id, or null when this request should run.
 */
export async function claimOp(db: PrismaClient, userId: string, opId: string): Promise<Response | null> {
  const claimed = await db.$executeRaw`
    INSERT INTO applied_ops ("userId", "opId", "status") VALUES (${userId}, ${opId}, 0)
    ON CONFLICT DO NOTHING`;
  if (claimed === 1) return null;
  const op = await db.appliedOp.findUnique({ where: { userId_opId: { userId, opId } } });
  if (!op || op.status === 0) {
    return Response.json({ error: { code: "in_progress", message: "This change is still being applied" } }, { status: 409, headers: { "retry-after": "2" } });
  }
  return new Response(op.status === 204 ? null : op.body, {
    status: op.status,
    headers: { "content-type": "application/json", "idempotent-replay": "true" },
  });
}

/** Stores the response of a claimed operation, or releases it when the request failed. */
export async function settleOp(db: PrismaClient, userId: string, opId: string, response: Response | null) {
  // Server errors and rate limits release the id so the client can retry.
  if (!response || response.status >= 500 || response.status === 429) {
    await db.appliedOp.deleteMany({ where: { userId, opId, status: 0 } });
    return;
  }
  const body = response.status === 204 ? null : await response.clone().text();
  await db.appliedOp.update({ where: { userId_opId: { userId, opId } }, data: { status: response.status, body } });
}

export async function pruneAppliedOps(db: PrismaClient, before = new Date(Date.now() - 30 * 86_400_000)) {
  const { count } = await db.appliedOp.deleteMany({ where: { createdAt: { lt: before } } });
  return count;
}
