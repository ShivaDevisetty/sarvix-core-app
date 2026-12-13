import "server-only";
import type { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { dateToDb, dbToDate, todayIn } from "@/lib/time";
import { loadSettings } from "@/modules/settings/server/settings";
import { HttpError, notFound, parseWith } from "@/server/api";
import { checkVersion, clientId, withoutId } from "@/server/sync";

/**
 * Generic per-account record store for the Phase 6 modules (docs/adr/0015).
 * Each row keeps its validated body in `data`; `columns` copies the fields used
 * for filters, sorting and reminders into real columns on every save. Every
 * query filters by userId (ADR 0003).
 */

type Db = PrismaClient;
export type Row = { id: string; userId: string | null; data: unknown; createdAt: Date; updatedAt: Date } & Record<string, unknown>;

type Delegate = {
  findMany(args: unknown): Promise<Row[]>;
  findFirst(args: unknown): Promise<Row | null>;
  create(args: unknown): Promise<Row>;
  update(args: unknown): Promise<Row>;
  delete(args: unknown): Promise<Row>;
  deleteMany(args: unknown): Promise<{ count: number }>;
  count(args: unknown): Promise<number>;
};

export type Collection<S extends z.ZodObject = z.ZodObject> = {
  /** Prisma delegate name, e.g. "bodyEntry". */
  model: string;
  /** Path segment, e.g. "body". */
  path: string;
  name: string;
  input: S;
  /** Columns written beside `data`. */
  columns?: (input: z.infer<S>) => Record<string, unknown>;
  /** Column used by ?from=&to= (a @db.Date column). */
  dateColumn?: string;
  orderBy?: Array<Partial<Record<string, "asc" | "desc">>>;
  /** Extra response fields read from columns. */
  extra?: (row: Row) => Record<string, unknown>;
  /** Fills in derived fields after validation (e.g. a recipe's nutrition). */
  prepare?: (input: z.infer<S>) => z.infer<S>;
  check?: (db: Db, userId: string, input: z.infer<S>, id: string | null) => Promise<void>;
  afterWrite?: (db: Db, userId: string, record: Record<string, unknown> & { id: string }) => Promise<void>;
  afterDelete?: (db: Db, userId: string, id: string) => Promise<void>;
  limit?: number;
};

export const delegate = (db: Db, model: string) => (db as unknown as Record<string, Delegate>)[model];

export const d = (v: string | null | undefined) => (v ? dateToDb(v) : null);

export function toRecord<S extends z.ZodObject>(c: Collection<S>, row: Row) {
  return {
    ...(row.data as Record<string, unknown>),
    ...c.extra?.(row),
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  } as z.infer<S> & { id: string; createdAt: string; updatedAt: string };
}

export type ListQuery = { from?: string; to?: string; q?: string; limit?: number; where?: Record<string, unknown> };

export async function listRecords<S extends z.ZodObject>(db: Db, c: Collection<S>, userId: string, query: ListQuery = {}) {
  const where: Record<string, unknown> = { userId, ...query.where };
  if (c.dateColumn && (query.from || query.to)) {
    where[c.dateColumn] = { ...(query.from ? { gte: dateToDb(query.from) } : {}), ...(query.to ? { lte: dateToDb(query.to) } : {}) };
  }
  const rows = await delegate(db, c.model).findMany({
    where,
    orderBy: c.orderBy ?? (c.dateColumn ? [{ [c.dateColumn]: "desc" }, { createdAt: "desc" }] : [{ createdAt: "desc" }]),
    take: Math.min(query.limit ?? c.limit ?? 2000, 5000),
  });
  const records = rows.map((r) => toRecord(c, r));
  const q = query.q?.trim().toLowerCase();
  return q ? records.filter((r) => JSON.stringify(r).toLowerCase().includes(q)) : records;
}

export async function ownRow(db: Db, c: Collection, userId: string, id: string) {
  const row = await delegate(db, c.model).findFirst({ where: { id, userId } });
  if (!row) throw notFound(c.name);
  return row;
}

export async function getRecord<S extends z.ZodObject>(db: Db, c: Collection<S>, userId: string, id: string) {
  return toRecord(c, await ownRow(db, c as unknown as Collection, userId, id));
}

export async function createRecord<S extends z.ZodObject>(db: Db, c: Collection<S>, userId: string, body: unknown, extraColumns: Record<string, unknown> = {}) {
  let input = parseWith(c.input, withoutId(body)) as z.infer<S>;
  if (c.prepare) input = c.prepare(input);
  await c.check?.(db, userId, input, null);
  const max = c.limit ?? 20_000;
  if ((await delegate(db, c.model).count({ where: { userId } })) >= max) throw new HttpError(409, "limit_reached", `You have reached the limit of ${max} ${c.name.toLowerCase()} records`);
  const id = clientId(body);
  const row = await delegate(db, c.model).create({ data: { ...(id ? { id } : {}), userId, data: input, ...c.columns?.(input), ...extraColumns } });
  const record = toRecord(c, row);
  await c.afterWrite?.(db, userId, record);
  return record;
}

/** Merges a partial body into the stored one and validates the result as a whole. */
export async function updateRecord<S extends z.ZodObject>(db: Db, c: Collection<S>, userId: string, id: string, body: unknown, extraColumns: Record<string, unknown> = {}) {
  const current = await ownRow(db, c as unknown as Collection, userId, id);
  checkVersion(current);
  const raw = (body ?? {}) as Record<string, unknown>;
  // Only the fields sent change; partial() would otherwise fill the rest with their defaults.
  const patch = Object.fromEntries(Object.entries(parseWith(c.input.partial(), raw) as object).filter(([k]) => k in raw));
  let input = parseWith(c.input, { ...(current.data as object), ...patch }) as z.infer<S>;
  if (c.prepare) input = c.prepare(input);
  await c.check?.(db, userId, input, id);
  const row = await delegate(db, c.model).update({ where: { id }, data: { data: input, ...c.columns?.(input), ...extraColumns } });
  const record = toRecord(c, row);
  await c.afterWrite?.(db, userId, record);
  return record;
}

export async function deleteRecord(db: Db, c: Collection, userId: string, id: string) {
  checkVersion(await ownRow(db, c, userId, id));
  await delegate(db, c.model).delete({ where: { id } });
  await c.afterDelete?.(db, userId, id);
}

export function readListQuery(url: URL): ListQuery {
  const p = url.searchParams;
  const date = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const limit = Number(p.get("limit"));
  return { from: date(p.get("from")), to: date(p.get("to")), q: p.get("q") ?? undefined, limit: Number.isFinite(limit) && limit > 0 ? limit : undefined };
}

// --- Module preferences --------------------------------------------------------

export async function readPrefs<T>(db: Db, userId: string, module: string, schema: z.ZodType<T>, defaults: T): Promise<T> {
  const row = await db.modulePrefs.findUnique({ where: { userId_module: { userId, module } } });
  if (!row) return defaults;
  const parsed = schema.safeParse({ ...(defaults as object), ...(row.data as object) });
  return parsed.success ? parsed.data : defaults;
}

export async function writePrefs<T>(db: Db, userId: string, module: string, schema: z.ZodType<T>, defaults: T, patch: unknown): Promise<T> {
  const current = await readPrefs(db, userId, module, schema, defaults);
  const next = parseWith(schema, { ...(current as object), ...(patch as object) });
  await db.modulePrefs.upsert({
    where: { userId_module: { userId, module } },
    create: { userId, module, data: next as object },
    update: { data: next as object },
  });
  return next;
}

export { dbToDate };

/** Today in the person's own time zone. */
export async function userToday(db: Db, userId: string) {
  return todayIn((await loadSettings(db, userId)).timeZone);
}
