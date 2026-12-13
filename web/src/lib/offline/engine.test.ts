import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiCallError, setOfflineEngine, syncNow } from "@/lib/api-client";
import { type Json, OfflineEngine, queueable } from "./engine";
import { MemoryStore } from "./store";

/** A small in-memory stand-in for the notes and tasks API. */
function fakeApi() {
  const s = {
    offline: false,
    dropNextAnswer: false,
    notes: [] as Json[],
    tasks: [] as Json[],
    counters: {} as Record<string, number>,
    applied: new Map<string, Response>(),
    requests: [] as string[],
    clock: 0,
  };
  const stamp = () => new Date(Date.UTC(2026, 11, 9, 10, 0, ++s.clock)).toISOString();
  const res = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const add = (list: Json[], r: Json) => {
    const row: Json = { createdAt: stamp(), updatedAt: stamp(), deletedAt: null, ...r };
    list.push(row);
    return row;
  };
  const fetchFn = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://x");
    const method = init.method ?? "GET";
    if (s.offline) throw new TypeError("Failed to fetch");
    s.requests.push(`${method} ${url.pathname}`);
    const headers = new Headers(init.headers);
    const body = init.body ? (JSON.parse(String(init.body)) as Json) : {};
    const handle = (): Response => {
      const [, , , col, id] = url.pathname.split("/");
      if (col === "sync") return res(200, { counters: s.counters, serverTime: stamp() });
      const key = headers.get("idempotency-key");
      if (key && s.applied.has(key)) return s.applied.get(key)!.clone();
      const list = col === "notes" ? s.notes : col === "tasks" ? s.tasks : null;
      if (!list) return res(404, { error: { code: "not_found", message: "x" } });
      const record = id ? list.find((r) => r.id === id) : undefined;
      if (id && !record) return res(404, { error: { code: "not_found", message: "x" } });
      const ifMatch = headers.get("if-match");
      if (record && ifMatch && ifMatch !== record.updatedAt) return res(409, { error: { code: "conflict", message: "Changed elsewhere" } });
      let out: Response;
      if (method === "GET") out = id ? res(200, record) : res(200, { [col!]: list.filter((r) => !r.deletedAt) });
      else if (method === "POST") {
        if (body.id && list.some((r) => r.id === body.id)) return res(409, { error: { code: "duplicate", message: "x" } });
        out = res(201, add(list, { id: body.id ?? `srv${s.clock}`, ...body }));
      } else if (method === "PATCH") {
        Object.assign(record!, body, { updatedAt: stamp() });
        out = res(200, record);
      } else {
        record!.deletedAt = stamp();
        out = res(204);
      }
      if (method !== "GET") {
        const m = col === "tasks" ? "todo" : "notes";
        s.counters[m] = (s.counters[m] ?? 0) + 1;
      }
      if (key) s.applied.set(key, out.clone());
      return out;
    };
    const out = handle();
    if (s.dropNextAnswer && method !== "GET") {
      s.dropNextAnswer = false;
      throw new TypeError("Connection lost");
    }
    return out;
  };
  return { s, add, stamp, fetchFn };
}

describe("offline engine (web)", () => {
  let f: ReturnType<typeof fakeApi>;
  let engine: OfflineEngine;

  beforeEach(() => {
    f = fakeApi();
    engine = new OfflineEngine(new MemoryStore());
    setOfflineEngine(engine);
    vi.stubGlobal("fetch", f.fetchFn);
  });
  afterEach(() => {
    setOfflineEngine(null);
    vi.unstubAllGlobals();
  });

  it("falls back to the saved copy offline, and says when there is none", async () => {
    f.add(f.s.notes, { id: "n1", title: "Packing" });
    const online = await api("/api/v1/notes");
    f.s.offline = true;
    expect(await api("/api/v1/notes")).toEqual(online);
    expect(engine.status.online).toBe(false);
    await expect(api("/api/v1/tasks")).rejects.toMatchObject({ code: "offline" });
  });

  it("queues creates, edits and deletes offline and replays them exactly once", async () => {
    const keep = f.add(f.s.tasks, { id: "t1", title: "Renew passport" });
    const drop = f.add(f.s.tasks, { id: "t2", title: "Old" });
    await api("/api/v1/tasks");
    f.s.offline = true;
    const created = await api<Json>("/api/v1/tasks", { method: "POST", body: { title: "Buy milk" } });
    expect(created.id).toMatch(/^c[a-z0-9]{24}$/);
    await api("/api/v1/tasks/t1", { method: "PATCH", body: { completed: true } });
    await api("/api/v1/tasks/t2", { method: "DELETE" });
    const saved = await api<{ tasks: Json[] }>("/api/v1/tasks");
    expect(saved.tasks.map((t) => t.title)).toEqual(["Buy milk", "Renew passport"]);
    expect(saved.tasks[1]!.completedAt).toBeTruthy();
    expect(engine.status.pending).toBe(3);

    f.s.offline = false;
    f.s.dropNextAnswer = true;
    expect((await syncNow())!.offline).toBe(true);
    expect((await syncNow())!.offline).toBe(false);
    expect(f.s.tasks.filter((t) => t.title === "Buy milk")).toHaveLength(1);
    expect(f.s.tasks.find((t) => t.title === "Buy milk")!.id).toBe(created.id);
    expect(keep.completed).toBe(true);
    expect(drop.deletedAt).toBeTruthy();
    expect(engine.status.pending).toBe(0);
  });

  it("keeps a later edit behind the offline create it depends on", async () => {
    f.s.offline = true;
    const note = await api<Json>("/api/v1/notes", { method: "POST", body: { title: "First" } });
    f.s.offline = false;
    await api(`/api/v1/notes/${note.id}`, { method: "PATCH", body: { title: "First, edited" } });
    await syncNow();
    expect(f.s.notes).toHaveLength(1);
    expect(f.s.notes[0]!.title).toBe("First, edited");
  });

  it.each(["keepMine", "keepTheirs", "keepBoth"] as const)("asks before overwriting a note changed elsewhere (%s)", async (choice) => {
    const note = f.add(f.s.notes, { id: "n1", title: "Ideas", body: "" });
    await api("/api/v1/notes");
    f.s.offline = true;
    await api("/api/v1/notes/n1", { method: "PATCH", body: { body: "Lisbon" } });
    Object.assign(note, { body: "Kyoto", updatedAt: f.stamp() });
    f.s.offline = false;
    expect((await syncNow())!.conflicts).toBe(1);
    expect(note.body).toBe("Kyoto");
    const [c] = await engine.conflicts();
    expect(c!.theirs?.body).toBe("Kyoto");
    await engine.resolve(c!, choice, (m, p, i) => f.fetchFn(p, { method: m, body: i?.body ? JSON.stringify(i.body) : undefined, headers: i?.headers }));
    const bodies = f.s.notes.filter((n) => !n.deletedAt).map((n) => n.body);
    if (choice === "keepMine") expect(bodies).toEqual(["Lisbon"]);
    if (choice === "keepTheirs") expect(bodies).toEqual(["Kyoto"]);
    if (choice === "keepBoth") expect(bodies.sort()).toEqual(["Kyoto", "Lisbon"]);
    expect(await engine.conflicts()).toEqual([]);
  });

  it("merges edits to different fields of a task", async () => {
    const task = f.add(f.s.tasks, { id: "t1", title: "Call bank", priority: "none" });
    await api("/api/v1/tasks");
    f.s.offline = true;
    await api("/api/v1/tasks/t1", { method: "PATCH", body: { title: "Call bank about card" } });
    Object.assign(task, { priority: "high", updatedAt: f.stamp() });
    f.s.offline = false;
    const report = (await syncNow())!;
    expect(report.merged).toBe(1);
    expect(task).toMatchObject({ title: "Call bank about card", priority: "high" });
  });

  it("never merges money: a Travel expense conflict always asks", async () => {
    const base = { id: "x1", amount: 1000, note: "Taxi", updatedAt: "2026-12-09T08:00:00.000Z" };
    await engine.remember("/api/v1/travel/expenses", { items: [base] });
    const sent: string[] = [];
    const send = async (method: string, path: string) => {
      sent.push(`${method} ${path}`);
      if (method === "PATCH") return new Response(JSON.stringify({ error: { code: "conflict", message: "x" } }), { status: 409 });
      if (path === "/api/v1/travel/expenses/x1") return new Response(JSON.stringify({ ...base, amount: 1200, updatedAt: "2026-12-09T09:00:00.000Z" }), { status: 200 });
      return new Response(JSON.stringify({ counters: {} }), { status: 200 });
    };
    const op = await engine.prepare("PATCH", "/api/v1/travel/expenses/x1", { note: "Taxi to airport" });
    expect(op.baseVersion).toBe(base.updatedAt);
    await engine.enqueue(op);
    expect((await engine.sync(send)).conflicts).toBe(1);
    expect(sent.filter((x) => x.startsWith("PATCH"))).toHaveLength(1);
  });

  it("refreshes only modules whose counter moved", async () => {
    f.add(f.s.notes, { id: "n1", title: "A" });
    await api("/api/v1/notes");
    await api("/api/v1/tasks");
    await syncNow();
    f.s.requests.length = 0;
    f.s.counters.notes = 99;
    await syncNow();
    expect(f.s.requests).toContain("GET /api/v1/notes");
    expect(f.s.requests).not.toContain("GET /api/v1/tasks");
  });

  it("keeps Vault answers only when turned on, and locks after 5 wrong offline tries", async () => {
    const answer = { browseKeyByMaster: "sealed" };
    vi.stubGlobal("fetch", async (input: string) => {
      if (f.s.offline) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(String(input).endsWith("/unlock") ? answer : {}), { status: 200 });
    });
    const unlock = () => api("/api/v1/vault/unlock", { method: "POST", body: { authMaster: "x" } });
    await unlock();
    f.s.offline = true;
    await expect(unlock()).rejects.toMatchObject({ code: "offline" });
    f.s.offline = false;
    await engine.setVaultOffline(true);
    await unlock();
    f.s.offline = true;
    expect(await unlock()).toEqual(answer);
    await engine.setFailedUnlocks(5);
    await expect(unlock()).rejects.toBeInstanceOf(ApiCallError);
    await engine.setVaultOffline(false);
    expect(await engine.store.keys("p:")).toEqual([]);
  });

  it("never queues changes carrying the view password, uploads or outside lookups", () => {
    expect(queueable("PATCH", "/api/v1/vault/items/v1", { authView: "k", secretBlob: "x" })).toBe(false);
    expect(queueable("PATCH", "/api/v1/vault/items/v1", { favorite: true, version: 2 })).toBe(true);
    expect(queueable("POST", "/api/v1/files/uploads", {})).toBe(false);
    expect(queueable("POST", "/api/v1/travel/parse-link", { url: "x" })).toBe(false);
    expect(queueable("POST", "/api/v1/notes", { title: "x" })).toBe(true);
  });
});
