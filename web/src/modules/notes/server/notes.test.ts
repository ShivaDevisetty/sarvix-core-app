import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

describe.skipIf(!process.env.DATABASE_URL)("notes API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let list: typeof import("@/app/api/v1/notes/route");
  let one: typeof import("@/app/api/v1/notes/[id]/route");
  let restore: typeof import("@/app/api/v1/notes/[id]/restore/route");
  let duplicate: typeof import("@/app/api/v1/notes/[id]/duplicate/route");
  let markdown: typeof import("@/app/api/v1/notes/[id]/markdown/route");

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestAccount("notes-a"), createTestAccount("notes-b")]);
    list = await import("@/app/api/v1/notes/route");
    one = await import("@/app/api/v1/notes/[id]/route");
    restore = await import("@/app/api/v1/notes/[id]/restore/route");
    duplicate = await import("@/app/api/v1/notes/[id]/duplicate/route");
    markdown = await import("@/app/api/v1/notes/[id]/markdown/route");
  });
  afterAll(() => deleteTestAccounts(a, b));

  const create = async (acc: TestAccount, body: unknown) => {
    const res = await list.POST(acc.req("/api/v1/notes", { method: "POST", body }), ctx());
    expect(res.status).toBe(201);
    return res.json();
  };
  const view = async (acc: TestAccount, query = "") => (await list.GET(acc.req(`/api/v1/notes${query}`), ctx())).json();

  it("creates notes with checklists and normalised tags, pinned first", async () => {
    await create(a, { title: "Groceries", checklist: [{ id: "1", text: "Milk", done: false }], tags: ["Home", " home ", "Errands"] });
    const pinned = await create(a, { title: "Wi-Fi password hint", body: "Ask **Ravi**", pinned: true, color: "yellow" });
    const body = await view(a);
    expect(body.notes[0].id).toBe(pinned.id);
    expect(body.notes[1]).toMatchObject({ title: "Groceries", tags: ["home", "errands"], checklist: [{ text: "Milk", done: false }] });
    expect(body.tags).toEqual(["errands", "home"]);
  });

  it("rejects invalid input", async () => {
    for (const body of [{ color: "neon" }, { title: "x".repeat(201) }, { unknown: true }, { remindAt: "tomorrow" }]) {
      const res = await list.POST(a.req("/api/v1/notes", { method: "POST", body }), ctx());
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("searches, filters by tag, archives", async () => {
    const note = await create(a, { title: "Passport renewal", body: "Book appointment at the PSK", tags: ["travel"] });
    expect((await view(a, "?q=psk")).notes.map((n: { id: string }) => n.id)).toEqual([note.id]);
    expect((await view(a, "?tag=travel")).notes).toHaveLength(1);
    await one.PATCH(a.req(`/api/v1/notes/${note.id}`, { method: "PATCH", body: { archived: true } }), ctx({ id: note.id }));
    expect((await view(a, "?q=psk")).notes).toHaveLength(0);
    expect((await view(a, "?view=archived")).notes.map((n: { id: string }) => n.id)).toEqual([note.id]);
  });

  it("deletes to Recently Deleted, restores, then deletes for good", async () => {
    const note = await create(a, { title: "Temporary" });
    const p = ctx({ id: note.id });
    expect((await one.DELETE(a.req(`/api/v1/notes/${note.id}`, { method: "DELETE" }), p)).status).toBe(204);
    expect((await view(a, "?view=deleted")).notes.map((n: { id: string }) => n.id)).toContain(note.id);
    expect((await one.PATCH(a.req(`/api/v1/notes/${note.id}`, { method: "PATCH", body: { title: "x" } }), p)).status).toBe(409);
    expect((await (await restore.POST(a.req(`/api/v1/notes/${note.id}/restore`, { method: "POST" }), p)).json()).deletedAt).toBeNull();
    await one.DELETE(a.req(`/api/v1/notes/${note.id}`, { method: "DELETE" }), p);
    await one.DELETE(a.req(`/api/v1/notes/${note.id}`, { method: "DELETE" }), p);
    expect((await one.GET(a.req(`/api/v1/notes/${note.id}`), p)).status).toBe(404);
  });

  it("duplicates and exports Markdown", async () => {
    const note = await create(a, { title: "Trip plan", body: "Day 1: Hampi", tags: ["travel"], checklist: [{ id: "a", text: "Tickets", done: true }] });
    const copy = await (await duplicate.POST(a.req(`/api/v1/notes/${note.id}/duplicate`, { method: "POST" }), ctx({ id: note.id }))).json();
    expect(copy).toMatchObject({ title: "Trip plan (copy)", body: "Day 1: Hampi", pinned: false });
    const res = await markdown.GET(a.req(`/api/v1/notes/${note.id}/markdown`), ctx({ id: note.id }));
    expect(res.headers.get("content-type")).toContain("text/markdown");
    expect(res.headers.get("content-disposition")).toContain('filename="Trip plan.md"');
    expect(await res.text()).toBe("# Trip plan\n\n#travel\n\nDay 1: Hampi\n\n- [x] Tickets\n");
  });

  it("never shows or changes another account's notes", async () => {
    const note = await create(a, { title: "Private" });
    const p = ctx({ id: note.id });
    expect((await one.GET(b.req(`/api/v1/notes/${note.id}`), p)).status).toBe(404);
    expect((await one.PATCH(b.req(`/api/v1/notes/${note.id}`, { method: "PATCH", body: { title: "hacked" } }), p)).status).toBe(404);
    expect((await one.DELETE(b.req(`/api/v1/notes/${note.id}`, { method: "DELETE" }), p)).status).toBe(404);
    expect((await view(b)).notes).toHaveLength(0);
  });
});
