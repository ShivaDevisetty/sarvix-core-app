import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BASE, createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const text = (s: string) => new TextEncoder().encode(s);

describe.skipIf(!process.env.DATABASE_URL)("My Files API (dev provider)", () => {
  let a: TestAccount;
  let b: TestAccount;
  let routes: {
    storage: typeof import("@/app/api/v1/storage/route");
    connect: typeof import("@/app/api/v1/storage/connect/route");
    sync: typeof import("@/app/api/v1/storage/sync/route");
    devUpload: typeof import("@/app/api/v1/storage/dev-upload/[id]/route");
    files: typeof import("@/app/api/v1/files/route");
    one: typeof import("@/app/api/v1/files/[id]/route");
    uploads: typeof import("@/app/api/v1/files/uploads/route");
    complete: typeof import("@/app/api/v1/files/[id]/complete/route");
    content: typeof import("@/app/api/v1/files/[id]/content/route");
    restore: typeof import("@/app/api/v1/files/[id]/restore/route");
    permanent: typeof import("@/app/api/v1/files/[id]/permanent/route");
    copy: typeof import("@/app/api/v1/files/[id]/copy/route");
    duplicates: typeof import("@/app/api/v1/files/duplicates/route");
    folders: typeof import("@/app/api/v1/files/folders/route");
    folder: typeof import("@/app/api/v1/files/folders/[id]/route");
    attachments: typeof import("@/app/api/v1/files/attachments/route");
    notes: typeof import("@/app/api/v1/notes/route");
  };

  beforeAll(async () => {
    vi.stubEnv("STORAGE_DEV_PROVIDER", "1");
    [a, b] = await Promise.all([createTestAccount("files-a"), createTestAccount("files-b")]);
    routes = {
      storage: await import("@/app/api/v1/storage/route"),
      connect: await import("@/app/api/v1/storage/connect/route"),
      sync: await import("@/app/api/v1/storage/sync/route"),
      devUpload: await import("@/app/api/v1/storage/dev-upload/[id]/route"),
      files: await import("@/app/api/v1/files/route"),
      one: await import("@/app/api/v1/files/[id]/route"),
      uploads: await import("@/app/api/v1/files/uploads/route"),
      complete: await import("@/app/api/v1/files/[id]/complete/route"),
      content: await import("@/app/api/v1/files/[id]/content/route"),
      restore: await import("@/app/api/v1/files/[id]/restore/route"),
      permanent: await import("@/app/api/v1/files/[id]/permanent/route"),
      copy: await import("@/app/api/v1/files/[id]/copy/route"),
      duplicates: await import("@/app/api/v1/files/duplicates/route"),
      folders: await import("@/app/api/v1/files/folders/route"),
      folder: await import("@/app/api/v1/files/folders/[id]/route"),
      attachments: await import("@/app/api/v1/files/attachments/route"),
      notes: await import("@/app/api/v1/notes/route"),
    };
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await deleteTestAccounts(a, b);
  });

  const connectDev = (acc: TestAccount) => routes.connect.POST(acc.req("/api/v1/storage/connect", { method: "POST", body: { provider: "dev" } }), ctx());

  /** Uploads like a client: start, PUT in chunks, complete. */
  async function upload(acc: TestAccount, name: string, data: Uint8Array, extra: Record<string, unknown> = {}, chunk = 7) {
    const start = await routes.uploads.POST(acc.req("/api/v1/files/uploads", { method: "POST", body: { name, size: data.length, mimeType: "x", sha256: sha(data), ...extra } }), ctx());
    const started = await start.json();
    if (started.kind !== "upload") return { status: start.status, body: started };
    const blobId = new URL(started.upload.url).pathname.split("/").pop()!;
    let final: { id: string } | undefined;
    for (let at = 0; at < data.length; at += chunk) {
      const end = Math.min(at + chunk, data.length) - 1;
      const res = await routes.devUpload.PUT(
        new Request(started.upload.url, { method: "PUT", headers: { "content-range": `bytes ${at}-${end}/${data.length}` }, body: data.slice(at, end + 1) }),
        ctx({ id: blobId }),
      );
      expect([201, 308]).toContain(res.status);
      if (res.status === 201) final = await res.json();
    }
    const done = await routes.complete.POST(
      acc.req(`/api/v1/files/${started.file.id}/complete`, { method: "POST", body: { providerFileId: final!.id } }),
      ctx({ id: started.file.id }),
    );
    return { status: done.status, body: await done.json() };
  }

  const list = async (acc: TestAccount, query = "") => (await routes.files.GET(acc.req(`/api/v1/files${query}`), ctx())).json();
  const pdf = text("%PDF-1.7\n% a small test document\n%%EOF\n");

  it("needs storage before uploading, then locks the first provider", async () => {
    const status = await (await routes.storage.GET(a.req("/api/v1/storage"), ctx())).json();
    expect(status.connection).toBeNull();
    expect(status.providers).toContainEqual({ id: "dev", available: true });
    expect((await upload(a, "early.pdf", pdf)).status).toBe(409);

    expect((await connectDev(a)).status).toBe(200);
    const switched = await routes.connect.POST(a.req("/api/v1/storage/connect", { method: "POST", body: { provider: "google" } }), ctx());
    expect(switched.status).toBe(409);
    expect((await switched.json()).error.code).toBe("provider_locked");
    const after = await (await routes.storage.GET(a.req("/api/v1/storage"), ctx())).json();
    expect(after.connection).toMatchObject({ provider: "dev", status: "connected" });
    await connectDev(b);
  });

  it("uploads in chunks, checks the content and serves it back with ranges", async () => {
    const { status, body } = await upload(a, "Rent agreement.pdf", pdf);
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: "Rent agreement.pdf", category: "document", mimeType: "application/pdf", status: "ready", size: pdf.length });
    expect((await list(a)).files.map((f: { id: string }) => f.id)).toContain(body.id);

    const full = await routes.content.GET(a.req(`/api/v1/files/${body.id}/content`), ctx({ id: body.id }));
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(pdf);
    expect(full.headers.get("content-security-policy")).toContain("sandbox");
    expect(full.headers.get("x-content-type-options")).toBe("nosniff");

    const req = a.req(`/api/v1/files/${body.id}/content`);
    req.headers.set("range", "bytes=0-3");
    const part = await routes.content.GET(req, ctx({ id: body.id }));
    expect(part.status).toBe(206);
    expect(await part.text()).toBe("%PDF");
    expect((await list(a, "?view=recent")).files[0].id).toBe(body.id);
  });

  it("refuses files whose content does not match their type", async () => {
    const program = text("MZ\x90\x00 pretend this is a program");
    const { status, body } = await upload(a, "invoice.pdf", program);
    expect(status).toBe(422);
    expect(body.error.code).toBe("content_mismatch");
    expect((await list(a, "?q=invoice")).files).toHaveLength(0);

    const exe = await routes.uploads.POST(a.req("/api/v1/files/uploads", { method: "POST", body: { name: "setup.exe", size: 10, mimeType: "x", sha256: "0".repeat(64) } }), ctx());
    expect(exe.status).toBe(415);
  });

  it("reuses a file with the same content instead of storing it twice", async () => {
    const note = await (await routes.notes.POST(a.req("/api/v1/notes", { method: "POST", body: { title: "Lease" } }), ctx())).json();
    const { status, body } = await upload(a, "lease-copy.pdf", pdf, { attachTo: { module: "note", recordId: note.id } });
    expect(status).toBe(200);
    expect(body.kind).toBe("duplicate");
    expect(body.file.name).toBe("Rent agreement.pdf");
    const attached = await (await routes.attachments.GET(a.req(`/api/v1/files/attachments?module=note&recordId=${note.id}`), ctx())).json();
    expect(attached.files.map((f: { id: string }) => f.id)).toEqual([body.file.id]);

    const details = await (await routes.one.GET(a.req(`/api/v1/files/${body.file.id}`), ctx({ id: body.file.id }))).json();
    expect(details.links).toEqual([{ module: "note", recordId: note.id, title: "Lease", href: `/notes/${note.id}` }]);
  });

  it("puts module uploads in a module folder and protects linked files", async () => {
    const note = await (await routes.notes.POST(a.req("/api/v1/notes", { method: "POST", body: { title: "Trip" } }), ctx())).json();
    const ticket = text("%PDF-1.4 flight ticket");
    const { body: file } = await upload(a, "ticket.pdf", ticket, { attachTo: { module: "note", recordId: note.id } });
    const folders = await (await routes.folders.GET(a.req("/api/v1/files/folders"), ctx())).json();
    expect(folders.folders.find((f: { id: string }) => f.id === file.folderId)).toMatchObject({ name: "Notes", module: "note" });

    const p = ctx({ id: file.id });
    const blocked = await routes.one.DELETE(a.req(`/api/v1/files/${file.id}`, { method: "DELETE" }), p);
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.code).toBe("file_linked");
    expect((await routes.permanent.DELETE(a.req(`/api/v1/files/${file.id}/permanent`, { method: "DELETE" }), p)).status).toBe(409);
    expect((await routes.one.DELETE(a.req(`/api/v1/files/${file.id}?force=1`, { method: "DELETE" }), p)).status).toBe(204);
    expect((await list(a, "?view=trash")).files.map((f: { id: string }) => f.id)).toContain(file.id);
    expect((await routes.restore.POST(a.req(`/api/v1/files/${file.id}/restore`, { method: "POST" }), p)).status).toBe(200);
    await routes.one.DELETE(a.req(`/api/v1/files/${file.id}?force=1`, { method: "DELETE" }), p);
    expect((await routes.permanent.DELETE(a.req(`/api/v1/files/${file.id}/permanent`, { method: "DELETE" }), p)).status).toBe(204);
    expect((await routes.one.GET(a.req(`/api/v1/files/${file.id}`), p)).status).toBe(404);
  });

  it("renames and moves without breaking links, and keeps folders tidy", async () => {
    const { body: file } = await upload(a, "scan.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
    const make = async (name: string, parentId?: string) =>
      routes.folders.POST(a.req("/api/v1/files/folders", { method: "POST", body: { name, parentId } }), ctx());
    const taxes = await (await make("Taxes")).json();
    const y2026 = await (await make("2026", taxes.id)).json();
    expect((await make("taxes")).status).toBe(409);

    const p = ctx({ id: file.id });
    const renamed = await routes.one.PATCH(a.req(`/api/v1/files/${file.id}`, { method: "PATCH", body: { name: "Form 16 scan.png", folderId: y2026.id } }), p);
    expect(await renamed.json()).toMatchObject({ name: "Form 16 scan.png", folderId: y2026.id });
    expect((await routes.one.PATCH(a.req(`/api/v1/files/${file.id}`, { method: "PATCH", body: { name: "Form 16.pdf" } }), p)).status).toBe(400);

    const inside = await list(a, `?folderId=${taxes.id}`);
    expect(inside.folders.map((f: { name: string }) => f.name)).toEqual(["2026"]);
    expect((await list(a, `?folderId=${y2026.id}`)).path.map((f: { name: string }) => f.name)).toEqual(["Taxes", "2026"]);

    const cycle = await routes.folder.PATCH(a.req(`/api/v1/files/folders/${taxes.id}`, { method: "PATCH", body: { parentId: y2026.id } }), ctx({ id: taxes.id }));
    expect(cycle.status).toBe(400);
    expect((await routes.folder.DELETE(a.req(`/api/v1/files/folders/${y2026.id}`, { method: "DELETE" }), ctx({ id: y2026.id }))).status).toBe(409);

    await routes.one.PATCH(a.req(`/api/v1/files/${file.id}`, { method: "PATCH", body: { hidden: true } }), p);
    expect((await list(a, "?q=form 16")).files).toHaveLength(0);
    expect((await list(a, "?view=hidden")).files.map((f: { id: string }) => f.id)).toEqual([file.id]);
  });

  it("copies on request and reports the duplicates", async () => {
    const original = (await list(a, "?q=Rent")).files[0];
    const copy = await routes.copy.POST(a.req(`/api/v1/files/${original.id}/copy`, { method: "POST" }), ctx({ id: original.id }));
    expect(copy.status).toBe(201);
    expect((await copy.json()).name).toBe("Rent agreement (copy).pdf");
    const dupes = await (await routes.duplicates.GET(a.req("/api/v1/files/duplicates"), ctx())).json();
    expect(dupes.groups.find((g: { sha256: string }) => g.sha256 === original.sha256).files).toHaveLength(2);
  });

  it("keeps each account's files private", async () => {
    const mine = (await list(a)).files[0];
    expect((await routes.one.GET(b.req(`/api/v1/files/${mine.id}`), ctx({ id: mine.id }))).status).toBe(404);
    expect((await routes.content.GET(b.req(`/api/v1/files/${mine.id}/content`), ctx({ id: mine.id }))).status).toBe(404);
    expect((await list(b)).files).toHaveLength(0);
  });

  it("marks files deleted directly in the provider as missing", async () => {
    const { requireDb } = await import("@/server/db");
    const { body: file } = await upload(a, "gone.txt", text("short lived"));
    const row = await requireDb().storedFile.findUniqueOrThrow({ where: { id: file.id } });
    await requireDb().devStorageBlob.delete({ where: { id: row.providerFileId! } });
    const result = await (await routes.sync.POST(a.req("/api/v1/storage/sync", { method: "POST" }), ctx())).json();
    expect(result.missing).toBe(1);
    expect((await list(a, "?q=gone")).files[0].status).toBe("missing");
  });
});

describe.skipIf(!process.env.DATABASE_URL)("connecting Google Drive", () => {
  let acc: TestAccount;

  beforeAll(async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");
    acc = await createTestAccount("files-google");
    const { googleDriver } = await import("@/modules/storage/server/drivers/google");
    const accounts = [
      { id: "g-1", email: "asha@gmail.test" },
      { id: "g-2", email: "someone-else@gmail.test" },
    ];
    let call = 0;
    vi.spyOn(googleDriver, "exchangeCode").mockImplementation(async () => ({
      tokens: { accessToken: "at", refreshToken: "rt", expiresAt: new Date(Date.now() + 3_600_000) },
      account: accounts[Math.min(call++, 1)]!,
    }));
    vi.spyOn(googleDriver, "ensureRoot").mockResolvedValue("root-folder");
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await deleteTestAccounts(acc);
  });

  async function signIn() {
    const connect = await import("@/app/api/v1/storage/connect/route");
    const res = await connect.POST(acc.req("/api/v1/storage/connect", { method: "POST", body: { provider: "google" } }), ctx());
    const url = new URL((await res.json()).url);
    expect(url.host).toBe("accounts.google.com");
    expect(url.searchParams.get("scope")).toContain("drive.file");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const callback = await import("@/app/api/v1/storage/callback/[provider]/route");
    // A phone's browser: no Sarvix session, so the page asks to confirm.
    return callback.GET(new Request(`${BASE}/api/v1/storage/callback/google?code=abc&state=${url.searchParams.get("state")}`), ctx({ provider: "google" }));
  }

  async function confirm(page: Response) {
    const html = await page.text();
    const state = html.match(/name="state" value="([^"]+)"/)![1]!;
    const route = await import("@/app/api/v1/storage/callback/confirm/route");
    return route.POST(new Request(`${BASE}/api/v1/storage/callback/confirm`, { method: "POST", headers: { origin: BASE }, body: new URLSearchParams({ state }) }));
  }

  it("asks for confirmation without a session, then connects", async () => {
    const page = await signIn();
    expect(page.status).toBe(200);
    const html = await page.clone().text();
    expect(html).toContain("asha@gmail.test");
    expect(html).not.toContain(acc.email);
    expect((await confirm(page)).status).toBe(200);

    const storage = await import("@/app/api/v1/storage/route");
    const { requireDb } = await import("@/server/db");
    await requireDb().storageConnection.update({ where: { userId: acc.userId }, data: { quotaCheckedAt: new Date() } });
    const status = await (await storage.GET(acc.req("/api/v1/storage"), ctx())).json();
    expect(status.connection).toMatchObject({ provider: "google", accountEmail: "asha@gmail.test", status: "connected" });
    const row = await requireDb().storageConnection.findUniqueOrThrow({ where: { userId: acc.userId } });
    expect(row.refreshToken).not.toContain("rt");
    expect(row.rootFolderId).toBe("root-folder");
  });

  it("refuses to reconnect a different Google account", async () => {
    const page = await signIn();
    const done = await confirm(page);
    expect(done.status).toBe(400);
    expect(await done.text()).toContain("Reconnect the same account");
  });

  it("rejects a confirmation posted from another site", async () => {
    const route = await import("@/app/api/v1/storage/callback/confirm/route");
    const res = await route.POST(new Request(`${BASE}/api/v1/storage/callback/confirm`, { method: "POST", headers: { origin: "https://evil.test" }, body: new URLSearchParams({ state: "x" }) }));
    expect(res.status).toBe(403);
  });
});
