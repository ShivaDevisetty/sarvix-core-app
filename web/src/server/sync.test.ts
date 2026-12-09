import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

type Handler = (req: Request, c: { params: Promise<never> }) => Promise<Response>;
const call = async (h: Handler, req: Request, params: Record<string, string> = {}) => {
  const res = await h(req, ctx(params) as never);
  return { status: res.status, headers: res.headers, body: res.status === 204 ? null : await res.json().catch(() => null) };
};
const newId = () => `c${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;

describe.skipIf(!process.env.DATABASE_URL)("Offline sync support", () => {
  let a: TestAccount;
  let b: TestAccount;
  let notes: typeof import("@/app/api/v1/notes/route");
  let note: typeof import("@/app/api/v1/notes/[id]/route");
  let tasks: typeof import("@/app/api/v1/tasks/route");
  let task: typeof import("@/app/api/v1/tasks/[id]/route");
  let travel: typeof import("@/app/api/v1/travel/[collection]/route");
  let travelItem: typeof import("@/app/api/v1/travel/[collection]/[id]/route");
  let sync: typeof import("@/app/api/v1/sync/route");

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestAccount("sync-a"), createTestAccount("sync-b")]);
    notes = await import("@/app/api/v1/notes/route");
    note = await import("@/app/api/v1/notes/[id]/route");
    tasks = await import("@/app/api/v1/tasks/route");
    task = await import("@/app/api/v1/tasks/[id]/route");
    travel = await import("@/app/api/v1/travel/[collection]/route");
    travelItem = await import("@/app/api/v1/travel/[collection]/[id]/route");
    sync = await import("@/app/api/v1/sync/route");
  });
  afterAll(() => deleteTestAccounts(a, b));

  const counters = async (acc: TestAccount) => (await call(sync.GET, acc.req("/api/v1/sync"))).body.counters as Record<string, number>;

  it("applies a replayed write once and returns the first response", async () => {
    const headers = { "idempotency-key": `op-${crypto.randomUUID()}` };
    const first = await call(tasks.POST, a.req("/api/v1/tasks", { method: "POST", body: { title: "Buy milk" }, headers }));
    const again = await call(tasks.POST, a.req("/api/v1/tasks", { method: "POST", body: { title: "Buy milk" }, headers }));
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.headers.get("idempotent-replay")).toBe("true");
    expect(again.body.id).toBe(first.body.id);
    const list = await call(tasks.GET, a.req("/api/v1/tasks?view=all"));
    expect(list.body.tasks.filter((t: { title: string }) => t.title === "Buy milk")).toHaveLength(1);

    // The same key from another account is a different operation.
    const other = await call(tasks.POST, b.req("/api/v1/tasks", { method: "POST", body: { title: "Other" }, headers }));
    expect(other.status).toBe(201);
    expect(other.body.id).not.toBe(first.body.id);

    expect((await call(tasks.POST, a.req("/api/v1/tasks", { method: "POST", body: { title: "x" }, headers: { "idempotency-key": "bad key!" } }))).status).toBe(400);
  });

  it("keeps a client-generated id and rejects a bad one", async () => {
    const id = newId();
    const created = await call(notes.POST, a.req("/api/v1/notes", { method: "POST", body: { id, title: "Offline", body: "made on the train" } }));
    expect(created.status).toBe(201);
    expect(created.body.id).toBe(id);
    expect((await call(notes.POST, a.req("/api/v1/notes", { method: "POST", body: { id: "Robert'); DROP", title: "x" } }))).status).toBe(400);
    // The same id again is a clash, not a second note; another account can't take it either.
    expect((await call(notes.POST, a.req("/api/v1/notes", { method: "POST", body: { id, title: "again" } }))).status).toBe(409);
    expect((await call(notes.POST, b.req("/api/v1/notes", { method: "POST", body: { id, title: "mine" } }))).status).toBe(409);
    expect((await call(note.GET, b.req(`/api/v1/notes/${id}`), { id })).status).toBe(404);

    const placeId = newId();
    const place = await call(travel.POST, a.req("/api/v1/travel/places", { method: "POST", body: { id: placeId, kind: "city", name: "Kyoto", country: "JP", status: "wishlist" } }), { collection: "places" });
    expect(place.body).toMatchObject({ id: placeId });
  });

  it("rejects an update or delete based on a stale copy", async () => {
    const created = (await call(notes.POST, a.req("/api/v1/notes", { method: "POST", body: { title: "v1" } }))).body;
    const base = created.updatedAt as string;
    const edited = await call(note.PATCH, a.req(`/api/v1/notes/${created.id}`, { method: "PATCH", body: { title: "v2" }, headers: { "if-match": base } }), { id: created.id });
    expect(edited.status).toBe(200);
    const stale = await call(note.PATCH, a.req(`/api/v1/notes/${created.id}`, { method: "PATCH", body: { title: "v3" }, headers: { "if-match": base } }), { id: created.id });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("conflict");
    expect((await call(note.GET, a.req(`/api/v1/notes/${created.id}`), { id: created.id })).body.title).toBe("v2");
    expect((await call(note.DELETE, a.req(`/api/v1/notes/${created.id}`, { method: "DELETE", headers: { "if-match": `"${base}"` } }), { id: created.id })).status).toBe(409);
    // Without If-Match, ordinary online edits behave as before.
    expect((await call(note.PATCH, a.req(`/api/v1/notes/${created.id}`, { method: "PATCH", body: { title: "v4" } }), { id: created.id })).status).toBe(200);

    const t = (await call(tasks.POST, a.req("/api/v1/tasks", { method: "POST", body: { title: "t1" } }))).body;
    await call(task.PATCH, a.req(`/api/v1/tasks/${t.id}`, { method: "PATCH", body: { title: "t2" } }), { id: t.id });
    expect((await call(task.PATCH, a.req(`/api/v1/tasks/${t.id}`, { method: "PATCH", body: { title: "t3" }, headers: { "if-match": t.updatedAt } }), { id: t.id })).status).toBe(409);

    const p = (await call(travel.POST, a.req("/api/v1/travel/places", { method: "POST", body: { kind: "city", name: "Oslo", country: "NO", status: "wishlist" } }), { collection: "places" })).body;
    await call(travelItem.PATCH, a.req(`/api/v1/travel/places/${p.id}`, { method: "PATCH", body: { name: "Oslo!" } }), { collection: "places", id: p.id });
    const r = await call(travelItem.DELETE, a.req(`/api/v1/travel/places/${p.id}`, { method: "DELETE", headers: { "if-match": p.updatedAt } }), { collection: "places", id: p.id });
    expect(r.status).toBe(409);
  });

  it("moves the change counters of the module written and the ones it affects", async () => {
    const before = await counters(a);
    const otherBefore = await counters(b);
    await call(tasks.POST, a.req("/api/v1/tasks", { method: "POST", body: { title: "count me" } }));
    const after = await counters(a);
    expect(after.todo).toBe((before.todo ?? 0) + 1);
    expect(after.calendar).toBe((before.calendar ?? 0) + 1);
    expect(after.notes ?? 0).toBe(before.notes ?? 0);
    // A failed write moves nothing, and other accounts are untouched.
    await call(tasks.POST, a.req("/api/v1/tasks", { method: "POST", body: {} }));
    expect((await counters(a)).todo).toBe(after.todo);
    expect(await counters(b)).toEqual(otherBefore);
  });
});
