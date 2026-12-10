import type { LocalStore } from "./store";

/**
 * Offline layer under `api()` (docs/adr/0006). The same design as the phone
 * app's OfflineEngine (mobile/lib/offline/offline_engine.dart):
 * - successful reads are saved, encrypted, in the browser and returned
 *   when the network is down;
 * - writes made offline wait in an outbox with an operation id
 *   (Idempotency-Key) and the version they were based on (If-Match), and are
 *   replayed in order;
 * - a change the server rejects because the record moved on becomes a
 *   conflict for the person to settle; nothing is overwritten silently;
 * - saved data is refreshed per module when its change counter moves.
 */

export type Json = Record<string, unknown>;
export type Sender = (method: string, path: string, init?: { body?: unknown; headers?: Record<string, string> }) => Promise<Response>;

export type PendingOp = {
  opId: string;
  seq: number;
  method: string;
  path: string;
  body: unknown;
  module: string;
  baseVersion: string | null;
  base: Json | null;
  createdAt: string;
};

export type ConflictKind = "changed" | "deletedElsewhere" | "rejected";
export type ConflictChoice = "keepMine" | "keepTheirs" | "keepBoth";
export type SyncConflict = { id: string; op: PendingOp; kind: ConflictKind; theirs: Json | null; message: string; at: string };

export type SyncReport = { applied: number; merged: number; conflicts: number; refreshed: number; offline: boolean; signedOut: boolean; modules: Set<string> };
export type OfflineStatus = { online: boolean; syncing: boolean; pending: number; conflicts: number; lastSync: string | null; vaultOffline: boolean };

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
  home: "home",
  search: "search",
};
const AGGREGATE = new Set(["home", "search"]);
const ID = /^(?=.*[0-9])[A-Za-z0-9_-]{2,64}$/;
const SERVER_FIELDS = new Set(["id", "createdAt", "updatedAt", "version", "deletedAt"]);
const ONLINE_ONLY =
  /\/(upload|uploads|connect|disconnect|reveal|reveal-all|unlock|verify-view|recovery|devices|export|parse-link|search|sync|complete-upload|confirm-recovery|afford|payoff|preview|run|reconcile|imports|snapshots|reminder)(\/|$)/;
const VAULT_POST = /^\/api\/v1\/(vault\/unlock|vault\/verify-view|vault\/items\/[A-Za-z0-9_-]+\/reveal|ids\/[A-Za-z0-9_-]+\/reveal)$/;
const COPY_FIELDS: Record<string, string[]> = {
  notes: ["title", "body", "checklist", "color", "tags", "pinned"],
  todo: ["title", "notes", "priority", "tags", "dueDate", "dueTime", "inMyDay"],
};

const bare = (path: string) => path.split("?")[0]!;
const isMap = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export function moduleOf(path: string): string | null {
  const m = /^\/api\/v1\/([^/?]+)/.exec(path);
  return m ? (SEGMENT_MODULE[m[1]!] ?? null) : null;
}

export function itemIdOf(path: string): string | null {
  const parts = bare(path).split("/");
  if (parts.length < 5) return null;
  const last = parts.at(-1)!;
  return ID.test(last) ? last : null;
}

function actionTarget(path: string): string | null {
  const parts = bare(path).split("/").slice(4, -1).reverse();
  return parts.find((p) => ID.test(p)) ?? null;
}

export const cacheableGet = (path: string) => path.startsWith("/api/v1/") && !path.startsWith("/api/v1/sync") && moduleOf(path) !== null;

/** Writes that may wait in the outbox (see the phone app for the reasons). */
export function queueable(method: string, path: string, body: unknown) {
  if (method === "GET" || method === "HEAD") return false;
  const mod = moduleOf(path);
  if (!mod || AGGREGATE.has(mod)) return false;
  if (ONLINE_ONLY.test(bare(path))) return false;
  if (path === "/api/v1/vault" || path.startsWith("/api/v1/vault/settings")) return false;
  if (isMap(body) && "authView" in body) return false;
  if (mod === "files" && method === "POST") return false;
  if (mod === "settings" && !path.startsWith("/api/v1/me/settings")) return false;
  return true;
}

export const vaultCacheable = (path: string) => VAULT_POST.test(path);

/** Cashflow collections whose create takes a client id (tags are keyed by name, rates by date). */
const CASHFLOW_CREATES = new Set(["accounts", "categories", "recipients", "transactions", "budgets", "funds", "pay-schedules", "bills", "debts", "reports"]);

function createsRecord(path: string) {
  const parts = bare(path).split("/");
  if (parts.length === 4) return ["notes", "tasks", "events"].includes(parts[3]!);
  if (parts.length === 5) {
    if (parts[3] === "cashflow") return CASHFLOW_CREATES.has(parts[4]!);
    if (parts[3] === "wealth") return ["assets", "liabilities", "goals"].includes(parts[4]!);
    return ["fitness", "travel", "journey"].includes(parts[3]!) && !["overview", "insights", "reports", "profile", "plan", "prefs", "library"].includes(parts[4]!);
  }
  return false;
}

export function isNetworkError(e: unknown) {
  return e instanceof TypeError || (e instanceof DOMException && (e.name === "AbortError" || e.name === "TimeoutError"));
}

const MODULE_LABELS: Record<string, string> = {
  notes: "Notes",
  todo: "To-Do",
  calendar: "Calendar",
  files: "My Files",
  vault: "Vault",
  ids: "My IDs",
  fitness: "Fitness",
  travel: "Travel",
  journey: "My Journey",
  cashflow: "Cashflow",
  wealth: "Wealth",
  settings: "Settings",
  notifications: "Reminders",
  membership: "Membership",
  home: "Home",
  search: "Search",
};
export const moduleLabel = (m: string) => MODULE_LABELS[m] ?? m;

export function describeOp(op: PendingOp) {
  const body = isMap(op.body) ? op.body : {};
  const what = op.method === "DELETE" ? "Delete" : op.method === "POST" && !itemIdOf(op.path) && "id" in body ? "New" : "Edit";
  const title = body.title ?? body.name ?? op.base?.title ?? op.base?.name;
  return typeof title === "string" && title ? `${what}: ${title}` : `${what} in ${moduleLabel(op.module)}`;
}

export const canKeepBoth = (c: SyncConflict) => c.op.module in COPY_FIELDS && c.op.method !== "DELETE";

function newId() {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const r = crypto.getRandomValues(new Uint8Array(24));
  const body = [...r.slice(0, 22)].map((b) => chars[b % 36]).join("");
  return `c${body}${r[22]! % 10}${chars[r[23]! % 26]}`;
}

function normalise(module: string, body: Json, now: string): Json {
  const out: Json = { ...body };
  delete out.authView;
  if (module === "todo" && "completed" in out) {
    out.completedAt = out.completed === true ? now : null;
    delete out.completed;
  }
  return out;
}

function defaults(module: string): Json {
  if (module === "notes") return { title: "", body: "", checklist: [], color: "default", tags: [], pinned: false, archived: false, remindAt: null, deletedAt: null };
  if (module === "todo") {
    return {
      parentId: null,
      notes: "",
      priority: "none",
      tags: [],
      startDate: null,
      dueDate: null,
      dueTime: null,
      inMyDay: false,
      remindAt: null,
      recurrence: null,
      completedAt: null,
      deletedAt: null,
      subtasks: [],
      overdue: false,
    };
  }
  return {};
}

function fitsView(module: string, path: string, r: Json) {
  const view = new URL(path, "http://x").searchParams.get("view");
  if (!view) return true;
  if (module === "notes") return view === "active";
  if (module === "todo") return view === "all" || (view === "inbox" && r.dueDate == null) || (view === "myday" && r.inMyDay === true);
  return !["deleted", "archived", "completed"].includes(view);
}

function replace(json: unknown, record: Json): unknown {
  if (Array.isArray(json)) return json.map((v) => replace(v, record));
  if (isMap(json)) {
    if (json.id === record.id) return { ...json, ...record };
    return Object.fromEntries(Object.entries(json).map(([k, v]) => [k, replace(v, record)]));
  }
  return json;
}

function remove(json: unknown, id: string): unknown {
  if (Array.isArray(json)) return json.filter((v) => !(isMap(v) && v.id === id)).map((v) => remove(v, id));
  if (isMap(json)) return Object.fromEntries(Object.entries(json).map(([k, v]) => [k, remove(v, id)]));
  return json;
}

function insert(json: unknown, record: Json): unknown {
  if (!isMap(json)) return json;
  for (const [k, v] of Object.entries(json)) {
    if (Array.isArray(v) && (v.length === 0 || (isMap(v[0]) && "id" in v[0]))) {
      if (v.some((x) => isMap(x) && x.id === record.id)) return json;
      return { ...json, [k]: [record, ...v] };
    }
  }
  return json;
}

async function decode(res: Response): Promise<Json> {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    const d = JSON.parse(text) as unknown;
    return isMap(d) ? d : {};
  } catch {
    return {};
  }
}

const errorCode = (b: Json) => (isMap(b.error) ? (b.error.code as string | undefined) : undefined);
const errorMessage = (b: Json) => (isMap(b.error) ? (b.error.message as string | undefined) : undefined) ?? "The server did not accept this change";

function headersFor(op: PendingOp) {
  return { "idempotency-key": op.opId, ...(op.baseVersion && op.method !== "POST" ? { "if-match": op.baseVersion } : {}) };
}

function rebased(op: PendingOp, theirs: Json): PendingOp {
  let body = op.body;
  if (isMap(body) && "version" in body && theirs.version != null) body = { ...body, version: theirs.version };
  return { ...op, opId: `${op.opId}_r${String(theirs.updatedAt).replace(/\D/g, "").slice(-8)}`, body, baseVersion: (theirs.updatedAt as string) ?? null, base: theirs };
}

function mergeable(module: string, body: Json) {
  if (["todo", "calendar", "journey", "fitness", "settings", "notifications"].includes(module)) return true;
  if (module === "notes") return !("body" in body) && !("checklist" in body);
  return false; // money and secrets: always the person's choice
}

export class OfflineEngine {
  private listeners = new Set<(s: OfflineStatus) => void>();
  status: OfflineStatus = { online: true, syncing: false, pending: 0, conflicts: 0, lastSync: null, vaultOffline: false };
  private running: Promise<SyncReport> | null = null;

  constructor(
    readonly store: LocalStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  subscribe(fn: (s: OfflineStatus) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private setStatus(patch: Partial<OfflineStatus>) {
    this.status = { ...this.status, ...patch };
    for (const fn of this.listeners) fn(this.status);
  }

  markOnline(online: boolean) {
    if (this.status.online !== online) this.setStatus({ online });
  }

  // --- Saved reads ---

  async cached(path: string): Promise<Json | null> {
    const raw = await this.store.read(`c:${path}`);
    return raw ? ((JSON.parse(raw) as { body: Json }).body ?? null) : null;
  }

  async remember(path: string, body: Json) {
    const mod = moduleOf(path);
    if (!mod) return;
    await this.store.write(`c:${path}`, JSON.stringify({ module: mod, at: this.now().toISOString(), body }));
    await this.index(body);
  }

  private async index(json: unknown): Promise<void> {
    if (Array.isArray(json)) {
      for (const v of json) await this.index(v);
    } else if (isMap(json)) {
      if (typeof json.id === "string" && typeof json.updatedAt === "string") await this.store.write(`r:${json.id}`, JSON.stringify(json));
      for (const v of Object.values(json)) await this.index(v);
    }
  }

  async record(id: string): Promise<Json | null> {
    const raw = await this.store.read(`r:${id}`);
    return raw ? (JSON.parse(raw) as Json) : null;
  }

  private async cachedPaths(modules?: Set<string>) {
    const out: string[] = [];
    for (const k of await this.store.keys("c:")) {
      const path = k.slice(2);
      if (!modules || modules.has(moduleOf(path) ?? "")) out.push(path);
    }
    return out;
  }

  // --- Outbox ---

  private async meta(): Promise<Json> {
    const raw = await this.store.read("meta");
    return raw ? (JSON.parse(raw) as Json) : {};
  }

  private async saveMeta(meta: Json) {
    await this.store.write("meta", JSON.stringify(meta));
  }

  async prepare(method: string, path: string, body: unknown): Promise<PendingOp> {
    let payload = body;
    const mod = moduleOf(path) ?? "other";
    const itemId = itemIdOf(path);
    if (method === "POST" && !itemId && createsRecord(path) && isMap(body) && body.id == null) payload = { ...body, id: newId() };
    const base = itemId ? await this.record(itemId) : null;
    return {
      opId: `op_${newId()}`,
      seq: 0,
      method,
      path,
      body: payload ?? null,
      module: mod,
      // A version made in this browser means nothing to the server.
      baseVersion: base?._local === true ? null : ((base?.updatedAt as string | undefined) ?? null),
      base,
      createdAt: this.now().toISOString(),
    };
  }

  async pending(): Promise<PendingOp[]> {
    const keys = (await this.store.keys("o:")).sort();
    const ops: PendingOp[] = [];
    for (const k of keys) {
      const raw = await this.store.read(k);
      if (raw) ops.push(JSON.parse(raw) as PendingOp);
    }
    return ops;
  }

  async hasPending() {
    return (await this.store.keys("o:")).length > 0;
  }

  private key = (op: PendingOp) => `o:${String(op.seq).padStart(10, "0")}`;

  async enqueue(op: PendingOp): Promise<PendingOp> {
    const meta = await this.meta();
    const seq = ((meta.seq as number | undefined) ?? 0) + 1;
    await this.saveMeta({ ...meta, seq });
    const queued = { ...op, seq };
    await this.store.write(this.key(queued), JSON.stringify(queued));
    await this.publish();
    return queued;
  }

  private drop(op: PendingOp) {
    return this.store.delete(this.key(op));
  }

  async applyLocally(op: PendingOp): Promise<Json> {
    const now = this.now().toISOString();
    const body = isMap(op.body) ? op.body : {};
    const itemId = itemIdOf(op.path);
    if (op.method === "DELETE" && itemId) {
      await this.rewrite(this.withAggregates(op.module), (j) => remove(j, itemId));
      return {};
    }
    if ((op.method === "PATCH" || op.method === "PUT") && itemId) {
      const current = (await this.record(itemId)) ?? { id: itemId };
      const merged = { ...current, ...normalise(op.module, body, now), updatedAt: now, _local: true };
      await this.store.write(`r:${itemId}`, JSON.stringify(merged));
      await this.rewrite(this.withAggregates(op.module), (j) => replace(j, merged));
      return merged;
    }
    if (op.method === "POST" && typeof body.id === "string" && !itemId) {
      const created = { ...defaults(op.module), ...normalise(op.module, body, now), createdAt: now, updatedAt: now, _local: true };
      await this.store.write(`r:${body.id}`, JSON.stringify(created));
      await this.insertEverywhere(op.path, created);
      return created;
    }
    const target = actionTarget(op.path);
    return target ? ((await this.record(target)) ?? {}) : {};
  }

  async confirmed(op: PendingOp, response: Json) {
    const itemId = itemIdOf(op.path);
    if (op.method === "DELETE" && itemId) {
      await this.rewrite(this.withAggregates(op.module), (j) => remove(j, itemId));
      await this.store.delete(`r:${itemId}`);
      return;
    }
    if (typeof response.id === "string" && typeof response.updatedAt === "string") {
      const existed = (await this.record(response.id)) !== null;
      await this.store.write(`r:${response.id}`, JSON.stringify(response));
      if (existed) await this.rewrite(this.withAggregates(op.module), (j) => replace(j, response));
      else if (op.method === "POST" && !itemId) await this.insertEverywhere(op.path, response);
    }
  }

  private withAggregates(module: string) {
    return new Set([module, ...AGGREGATE]);
  }

  private async rewrite(modules: Set<string>, change: (json: unknown) => unknown, only?: (path: string) => boolean) {
    for (const path of await this.cachedPaths(modules)) {
      if (only && !only(path)) continue;
      const raw = await this.store.read(`c:${path}`);
      if (!raw) continue;
      const entry = JSON.parse(raw) as Json;
      const after = change(entry.body);
      if (JSON.stringify(after) !== JSON.stringify(entry.body)) await this.store.write(`c:${path}`, JSON.stringify({ ...entry, body: after }));
    }
  }

  private insertEverywhere(collectionPath: string, record: Json) {
    const mod = moduleOf(collectionPath) ?? "";
    const b = bare(collectionPath);
    return this.rewrite(new Set([mod]), (j) => insert(j, record), (p) => bare(p) === b && fitsView(mod, p, record));
  }

  // --- Replay ---

  sync(send: Sender): Promise<SyncReport> {
    this.running ??= this.doSync(send).finally(() => (this.running = null));
    return this.running;
  }

  private async doSync(send: Sender): Promise<SyncReport> {
    this.setStatus({ syncing: true });
    const report: SyncReport = { applied: 0, merged: 0, conflicts: 0, refreshed: 0, offline: false, signedOut: false, modules: new Set() };
    try {
      await this.replay(send, report);
      if (!report.offline && !report.signedOut) await this.refresh(send, report);
      if (!report.offline && !report.signedOut) await this.saveMeta({ ...(await this.meta()), lastSync: this.now().toISOString() });
    } finally {
      await this.publish({ online: !report.offline, syncing: false });
    }
    return report;
  }

  private async replay(send: Sender, report: SyncReport) {
    for (const op of await this.pending()) {
      let res: Response;
      try {
        res = await send(op.method, op.path, { body: op.body, headers: headersFor(op) });
      } catch (e) {
        if (isNetworkError(e)) {
          report.offline = true;
          return;
        }
        throw e;
      }
      if ((await this.settle(send, op, res, report)) === "stop") return;
    }
  }

  private async settle(send: Sender, op: PendingOp, res: Response, report: SyncReport): Promise<"next" | "stop"> {
    const body = await decode(res);
    const code = errorCode(body);
    const s = res.status;
    if (s >= 200 && s < 300) {
      await this.drop(op);
      await this.confirmed(op, body);
      report.applied++;
      report.modules.add(op.module);
      return "next";
    }
    if (s === 401) {
      report.signedOut = true;
      return "stop";
    }
    if (s >= 500 || s === 429 || (s === 409 && code === "in_progress")) {
      report.offline = s >= 500;
      return "stop";
    }
    if (s === 409 && code === "duplicate" && op.method === "POST") {
      await this.drop(op);
      report.modules.add(op.module);
      return "next";
    }
    if (s === 404 && op.method === "DELETE") {
      await this.drop(op);
      return "next";
    }
    if (s === 409 && (code === "conflict" || code === "version_conflict")) {
      const theirs = await this.fetchTheirs(send, op);
      if (theirs && (await this.autoMerge(send, op, theirs, report))) return "next";
      await this.conflict(op, "changed", theirs, errorMessage(body));
      report.conflicts++;
      return "next";
    }
    await this.conflict(op, s === 404 ? "deletedElsewhere" : "rejected", null, errorMessage(body));
    report.conflicts++;
    return "next";
  }

  private async fetchTheirs(send: Sender, op: PendingOp): Promise<Json | null> {
    const id = itemIdOf(op.path) ?? actionTarget(op.path);
    if (!id) return null;
    const b = bare(op.path);
    const itemPath = b.slice(0, b.indexOf(id) + id.length);
    try {
      const res = await send("GET", itemPath);
      if (res.status !== 200) return null;
      const theirs = await decode(res);
      await this.store.write(`r:${id}`, JSON.stringify(theirs));
      return theirs;
    } catch {
      return null;
    }
  }

  private async autoMerge(send: Sender, op: PendingOp, theirs: Json, report: SyncReport) {
    const base = op.base;
    const body = op.body;
    if (!base || !isMap(body) || op.method === "DELETE" || !mergeable(op.module, body)) return false;
    const changedThere = new Set(
      [...new Set([...Object.keys(base), ...Object.keys(theirs)])].filter(
        (k) => !SERVER_FIELDS.has(k) && !k.startsWith("_") && JSON.stringify(base[k]) !== JSON.stringify(theirs[k]),
      ),
    );
    if (Object.keys(body).some((k) => changedThere.has(k))) return false;
    const retry = rebased(op, theirs);
    try {
      const res = await send(retry.method, retry.path, { body: retry.body, headers: headersFor(retry) });
      if (res.ok) {
        await this.drop(op);
        await this.confirmed(op, await decode(res));
        report.applied++;
        report.merged++;
        report.modules.add(op.module);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  // --- Conflicts ---

  private async conflict(op: PendingOp, kind: ConflictKind, theirs: Json | null, message: string) {
    await this.drop(op);
    const c: SyncConflict = { id: op.opId, op, kind, theirs, message, at: this.now().toISOString() };
    await this.store.write(`x:${c.id}`, JSON.stringify(c));
  }

  async conflicts(): Promise<SyncConflict[]> {
    const out: SyncConflict[] = [];
    for (const k of await this.store.keys("x:")) {
      const raw = await this.store.read(k);
      if (raw) out.push(JSON.parse(raw) as SyncConflict);
    }
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }

  async resolve(c: SyncConflict, choice: ConflictChoice, send: Sender) {
    if (choice === "keepTheirs") {
      if (c.theirs) await this.rewrite(this.withAggregates(c.op.module), (j) => replace(j, c.theirs!));
    } else if (choice === "keepMine") {
      if (c.kind === "deletedElsewhere" && c.op.method !== "DELETE") {
        const again = await this.recreate(c);
        if (again) await this.enqueue(again);
      } else {
        const op = c.theirs ? { ...rebased(c.op, c.theirs), opId: `op_${newId()}` } : { ...c.op, opId: `op_${newId()}`, baseVersion: null, base: null };
        await this.enqueue(op);
      }
    } else {
      const copy = await this.copyOf(c);
      if (copy) await this.enqueue(copy);
      if (c.theirs) await this.rewrite(this.withAggregates(c.op.module), (j) => replace(j, c.theirs!));
    }
    await this.store.delete(`x:${c.id}`);
    await this.publish();
    await this.sync(send);
  }

  private mine(c: SyncConflict): Json {
    return { ...(c.op.base ?? {}), ...(isMap(c.op.body) ? c.op.body : {}) };
  }

  private async copyOf(c: SyncConflict) {
    const fields = COPY_FIELDS[c.op.module];
    if (!fields) return null;
    const mine = this.mine(c);
    const body: Json = Object.fromEntries(fields.filter((f) => f in mine).map((f) => [f, mine[f]]));
    body.title = `${(body.title as string | undefined) ?? ""} (copy)`.trim();
    const op = await this.prepare("POST", c.op.module === "todo" ? "/api/v1/tasks" : "/api/v1/notes", body);
    await this.applyLocally(op);
    return op;
  }

  private async recreate(c: SyncConflict) {
    if (!itemIdOf(c.op.path)) return null;
    const b = bare(c.op.path);
    const collection = b.slice(0, b.lastIndexOf("/"));
    if (!createsRecord(collection)) return null;
    const mine = this.mine(c);
    const fields = COPY_FIELDS[c.op.module];
    const body = fields
      ? Object.fromEntries(fields.filter((f) => f in mine).map((f) => [f, mine[f]]))
      : Object.fromEntries(Object.entries(mine).filter(([k]) => !SERVER_FIELDS.has(k) && !k.startsWith("_")));
    return this.prepare("POST", collection, body);
  }

  // --- Refresh ---

  private async refresh(send: Sender, report: SyncReport) {
    let res: Response;
    try {
      res = await send("GET", "/api/v1/sync");
    } catch (e) {
      if (isNetworkError(e)) report.offline = true;
      return;
    }
    if (res.status === 401) {
      report.signedOut = true;
      return;
    }
    if (res.status !== 200) return;
    const counters = ((await decode(res)).counters ?? {}) as Record<string, number>;
    const meta = await this.meta();
    const before = (meta.counters ?? {}) as Record<string, number>;
    const changed = new Set<string>([...Object.keys(counters).filter((k) => before[k] !== counters[k]), ...report.modules]);
    if (!("counters" in meta)) for (const m of Object.values(SEGMENT_MODULE)) changed.add(m);
    if (changed.size > 0) for (const m of AGGREGATE) changed.add(m);
    for (const path of await this.cachedPaths(changed)) {
      try {
        const r = await send("GET", path);
        if (r.status === 200) {
          await this.remember(path, await decode(r));
          report.refreshed++;
        } else if (r.status === 404) {
          await this.store.delete(`c:${path}`);
        }
      } catch (e) {
        if (isNetworkError(e)) {
          report.offline = true;
          return;
        }
      }
    }
    await this.saveMeta({ ...(await this.meta()), counters });
  }

  async prewarm(send: Sender, paths: string[]) {
    let saved = 0;
    for (const path of paths) {
      try {
        const r = await send("GET", path);
        if (r.status === 200) {
          await this.remember(path, await decode(r));
          saved++;
        }
      } catch (e) {
        if (isNetworkError(e)) break;
      }
    }
    await this.saveMeta({ ...(await this.meta()), prewarmedAt: this.now().toISOString() });
    await this.publish();
    return saved;
  }

  async prewarmedAt() {
    return ((await this.meta()).prewarmedAt as string | undefined) ?? null;
  }

  // --- Vault offline ---

  async vaultOffline() {
    return (await this.meta()).vaultOffline === true;
  }

  async setVaultOffline(on: boolean) {
    await this.saveMeta({ ...(await this.meta()), vaultOffline: on });
    if (!on) for (const k of await this.store.keys("p:")) await this.store.delete(k);
    await this.publish();
  }

  rememberPost(path: string, body: Json) {
    return this.store.write(`p:${path}`, JSON.stringify(body));
  }

  async cachedPost(path: string): Promise<Json | null> {
    const raw = await this.store.read(`p:${path}`);
    return raw ? (JSON.parse(raw) as Json) : null;
  }

  async failedUnlocks() {
    return ((await this.meta()).failedUnlocks as number | undefined) ?? 0;
  }

  async setFailedUnlocks(n: number) {
    await this.saveMeta({ ...(await this.meta()), failedUnlocks: n });
  }

  // --- Status ---

  async publish(patch: Partial<OfflineStatus> = {}) {
    const meta = await this.meta();
    this.setStatus({
      ...patch,
      pending: (await this.store.keys("o:")).length,
      conflicts: (await this.store.keys("x:")).length,
      lastSync: (meta.lastSync as string | undefined) ?? null,
      vaultOffline: meta.vaultOffline === true,
    });
  }

  async savedByModule() {
    const out: Record<string, number> = {};
    for (const p of await this.cachedPaths()) {
      const m = moduleOf(p);
      if (m) out[m] = (out[m] ?? 0) + 1;
    }
    return out;
  }

  /** Removes saved data; waiting changes are kept unless `everything` (sign-out). */
  async clear(everything = false) {
    if (everything) {
      await this.store.clear();
      this.setStatus({ pending: 0, conflicts: 0, lastSync: null, vaultOffline: false });
      return;
    }
    for (const prefix of ["c:", "r:", "p:"]) for (const k of await this.store.keys(prefix)) await this.store.delete(k);
    const meta = await this.meta();
    delete meta.counters;
    await this.saveMeta(meta);
    await this.publish();
  }
}
