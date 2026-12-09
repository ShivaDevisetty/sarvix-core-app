import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";
import { AAD, randomBytes, seal, sealJson, toB64 } from "../crypto";

const hexKey = () => Buffer.from(randomBytes(32)).toString("hex");
const salt = () => toB64(randomBytes(16));
const KDF = { alg: "argon2id", memoryKiB: 19456, iterations: 2, parallelism: 1 } as const;

/** What a device would send: real envelopes, and auth keys standing in for password-derived ones. */
async function deviceKeys() {
  const browseKey = randomBytes(32);
  const secretKey = randomBytes(32);
  const wrap = randomBytes(32);
  return {
    browseKey,
    secretKey,
    authMaster: hexKey(),
    authView: hexKey(),
    authRecovery: hexKey(),
    setup: async function () {
      return {
        kdf: KDF,
        saltMaster: salt(),
        saltView: salt(),
        authMaster: this.authMaster,
        authView: this.authView,
        authRecovery: this.authRecovery,
        browseKeyByMaster: await seal(wrap, browseKey, AAD.browseByMaster),
        secretKeyByView: await seal(wrap, secretKey, AAD.secretByView),
        browseKeyByRecovery: await seal(wrap, browseKey, AAD.browseByRecovery),
        secretKeyByRecovery: await seal(wrap, secretKey, AAD.secretByRecovery),
      };
    },
  };
}

describe.skipIf(!process.env.DATABASE_URL)("Vault and My IDs API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let keys: Awaited<ReturnType<typeof deviceKeys>>;
  let r: {
    vault: typeof import("@/app/api/v1/vault/route");
    unlock: typeof import("@/app/api/v1/vault/unlock/route");
    items: typeof import("@/app/api/v1/vault/items/route");
    item: typeof import("@/app/api/v1/vault/items/[id]/route");
    reveal: typeof import("@/app/api/v1/vault/items/[id]/reveal/route");
    devices: typeof import("@/app/api/v1/vault/devices/route");
    deviceUnlock: typeof import("@/app/api/v1/vault/devices/[id]/unlock/route");
    recovery: typeof import("@/app/api/v1/vault/recovery/route");
    master: typeof import("@/app/api/v1/vault/master-password/route");
    events: typeof import("@/app/api/v1/vault/events/route");
    ids: typeof import("@/app/api/v1/ids/route");
    id: typeof import("@/app/api/v1/ids/[id]/route");
    renew: typeof import("@/app/api/v1/ids/[id]/renew/route");
    calEvent: typeof import("@/app/api/v1/events/[id]/route");
    uploads: typeof import("@/app/api/v1/files/uploads/route");
    complete: typeof import("@/app/api/v1/files/[id]/complete/route");
    devUpload: typeof import("@/app/api/v1/storage/dev-upload/[id]/route");
    connect: typeof import("@/app/api/v1/storage/connect/route");
    files: typeof import("@/app/api/v1/files/route");
    search: typeof import("@/app/api/v1/search/route");
  };
  let db: import("@/generated/prisma/client").PrismaClient;

  beforeAll(async () => {
    vi.stubEnv("STORAGE_DEV_PROVIDER", "1");
    [a, b] = await Promise.all([createTestAccount("vault-a"), createTestAccount("vault-b")]);
    keys = await deviceKeys();
    db = (await import("@/server/db")).requireDb();
    r = {
      vault: await import("@/app/api/v1/vault/route"),
      unlock: await import("@/app/api/v1/vault/unlock/route"),
      items: await import("@/app/api/v1/vault/items/route"),
      item: await import("@/app/api/v1/vault/items/[id]/route"),
      reveal: await import("@/app/api/v1/vault/items/[id]/reveal/route"),
      devices: await import("@/app/api/v1/vault/devices/route"),
      deviceUnlock: await import("@/app/api/v1/vault/devices/[id]/unlock/route"),
      recovery: await import("@/app/api/v1/vault/recovery/route"),
      master: await import("@/app/api/v1/vault/master-password/route"),
      events: await import("@/app/api/v1/vault/events/route"),
      ids: await import("@/app/api/v1/ids/route"),
      id: await import("@/app/api/v1/ids/[id]/route"),
      renew: await import("@/app/api/v1/ids/[id]/renew/route"),
      calEvent: await import("@/app/api/v1/events/[id]/route"),
      uploads: await import("@/app/api/v1/files/uploads/route"),
      complete: await import("@/app/api/v1/files/[id]/complete/route"),
      devUpload: await import("@/app/api/v1/storage/dev-upload/[id]/route"),
      connect: await import("@/app/api/v1/storage/connect/route"),
      files: await import("@/app/api/v1/files/route"),
      search: await import("@/app/api/v1/search/route"),
    };
  });

  afterAll(() => deleteTestAccounts(a, b));

  const post = (acc: TestAccount, path: string, body?: unknown) => acc.req(path, { method: "POST", body });

  it("sets up a Vault and refuses the same password twice", async () => {
    const status = await (await r.vault.GET(a.req("/api/v1/vault"), ctx())).json();
    expect(status.exists).toBe(false);

    const same = { ...(await keys.setup()), authView: keys.authMaster };
    expect((await r.vault.POST(post(a, "/api/v1/vault", same), ctx())).status).toBe(400);

    const res = await r.vault.POST(post(a, "/api/v1/vault", await keys.setup()), ctx());
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created).toMatchObject({ exists: true, recoveryConfirmed: false });
    expect(JSON.stringify(created)).not.toContain(keys.authMaster);
    expect((await r.vault.POST(post(a, "/api/v1/vault", await keys.setup()), ctx())).status).toBe(409);
  });

  it("returns the wrapped browse key only for the right master password", async () => {
    expect((await r.unlock.POST(post(a, "/api/v1/vault/unlock", { authMaster: hexKey() }), ctx())).status).toBe(401);
    const ok = await r.unlock.POST(post(a, "/api/v1/vault/unlock", { authMaster: keys.authMaster }), ctx());
    expect(ok.status).toBe(200);
    expect((await ok.json()).browseKeyByMaster).toMatch(/^sxv1\./);
    // b has no Vault and cannot reach a's.
    expect((await r.unlock.POST(post(b, "/api/v1/vault/unlock", { authMaster: keys.authMaster }), ctx())).status).toBe(404);
  });

  const itemId = randomUUID();
  const password = "correct-horse-staple-91!";

  it("stores only envelopes and reveals secrets only with the view password", async () => {
    const body = {
      id: itemId,
      category: "login",
      browseBlob: await sealJson(keys.browseKey, { title: "Bank", username: "asha@example.test" }, AAD.itemBrowse(itemId)),
      secretBlob: await sealJson(keys.secretKey, { password, history: [] }, AAD.itemSecret(itemId)),
      reviewAt: "2027-03-01",
      reviewEveryDays: 90,
      authView: keys.authView,
    };
    expect((await r.items.POST(post(a, "/api/v1/vault/items", { ...body, authView: keys.authMaster }), ctx())).status).toBe(401);
    expect((await r.items.POST(post(a, "/api/v1/vault/items", body), ctx())).status).toBe(201);

    const row = await db.vaultItem.findUniqueOrThrow({ where: { id: itemId } });
    for (const value of Object.values(row)) {
      if (typeof value === "string") {
        expect(value).not.toContain(password);
        expect(value).not.toContain("Bank");
        expect(value).not.toContain("asha");
      }
    }
    const list = await (await r.items.GET(a.req("/api/v1/vault/items"), ctx())).json();
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).not.toHaveProperty("secretBlob");

    expect((await r.reveal.POST(post(a, `/api/v1/vault/items/${itemId}/reveal`, { authView: keys.authMaster }), ctx({ id: itemId }))).status).toBe(401);
    const revealed = await (await r.reveal.POST(post(a, `/api/v1/vault/items/${itemId}/reveal`, { authView: keys.authView }), ctx({ id: itemId }))).json();
    expect(revealed.secretBlob).toBe(row.secretBlob);
    expect((await r.reveal.POST(post(b, `/api/v1/vault/items/${itemId}/reveal`, { authView: keys.authView }), ctx({ id: itemId }))).status).toBe(404);

    const events = await (await r.events.GET(a.req("/api/v1/vault/events"), ctx())).json();
    expect(events.events.map((e: { kind: string }) => e.kind)).toEqual(expect.arrayContaining(["create", "reveal", "view_failed", "unlock"]));
  });

  it("keeps a generic, read-only review event in the Calendar", async () => {
    const event = await db.event.findFirstOrThrow({ where: { sourceType: "vault_review", sourceId: itemId } });
    expect(event.title).toBe("Password review due");
    expect(event.reminderMinutes).toEqual([0, 7 * 1440]);
    const edit = await r.calEvent.DELETE(a.req(`/api/v1/events/${event.id}`, { method: "DELETE" }), ctx({ id: event.id }));
    expect(edit.status).toBe(409);

    const item = await db.vaultItem.findUniqueOrThrow({ where: { id: itemId } });
    const stale = await r.item.PATCH(
      a.req(`/api/v1/vault/items/${itemId}`, { method: "PATCH", body: { version: item.version + 5, favorite: true } }),
      ctx({ id: itemId }),
    );
    expect(stale.status).toBe(409);
    const cleared = await r.item.PATCH(
      a.req(`/api/v1/vault/items/${itemId}`, { method: "PATCH", body: { version: item.version, reviewAt: null } }),
      ctx({ id: itemId }),
    );
    expect(cleared.status).toBe(200);
    expect(await db.event.findFirst({ where: { sourceType: "vault_review", sourceId: itemId } })).toBeNull();
  });

  it("hides encrypted attachments from My Files and search", async () => {
    await r.connect.POST(post(a, "/api/v1/storage/connect", { provider: "dev" }), ctx());
    const bytes = randomBytes(64);
    const start = await r.uploads.POST(
      post(a, "/api/v1/files/uploads", {
        name: "attachment.sxv",
        size: bytes.length,
        mimeType: "application/octet-stream",
        sha256: "0".repeat(64),
        attachTo: { module: "vault", recordId: itemId },
      }),
      ctx(),
    );
    expect(start.status).toBe(201);
    const started = await start.json();
    const file = await db.storedFile.findUniqueOrThrow({ where: { id: started.file.id } });
    expect(file).toMatchObject({ protected: true, folderId: null, mimeType: "application/octet-stream" });

    // Plain files cannot be attached through the protected path.
    const plain = await r.uploads.POST(
      post(a, "/api/v1/files/uploads", { name: "passport.jpg", size: 10, mimeType: "image/jpeg", sha256: "1".repeat(64), attachTo: { module: "vault", recordId: itemId } }),
      ctx(),
    );
    expect(plain.status).toBe(400);

    await db.storedFile.update({ where: { id: file.id }, data: { status: "ready" } });
    const listed = await (await r.files.GET(a.req("/api/v1/files?view=all"), ctx())).json();
    expect(listed.files.map((f: { id: string }) => f.id)).not.toContain(file.id);
    const found = await (await r.search.GET(a.req("/api/v1/search?q=attachment"), ctx())).json();
    expect(JSON.stringify(found)).not.toContain(file.id);
  });

  it("locks the Vault after five wrong passwords and notifies", async () => {
    await db.vault.update({ where: { userId: a.userId }, data: { masterFailures: 0, viewFailures: 0, lockedUntil: null } });
    for (let i = 0; i < 4; i++) expect((await r.unlock.POST(post(a, "/api/v1/vault/unlock", { authMaster: hexKey() }), ctx())).status).toBe(401);
    expect((await r.unlock.POST(post(a, "/api/v1/vault/unlock", { authMaster: hexKey() }), ctx())).status).toBe(401);
    const locked = await r.unlock.POST(post(a, "/api/v1/vault/unlock", { authMaster: keys.authMaster }), ctx());
    expect(locked.status).toBe(423);
    expect(await db.notification.count({ where: { userId: a.userId, title: "Vault locked after wrong passwords" } })).toBe(1);
    await db.vault.update({ where: { userId: a.userId }, data: { lockedUntil: null } });
  });

  it("revokes a device after five wrong PINs, and all devices on master change", async () => {
    const deviceId = randomUUID();
    const deviceAuth = hexKey();
    const reg = await r.devices.POST(
      post(a, "/api/v1/vault/devices", {
        id: deviceId,
        kind: "pin",
        label: "Test phone",
        wrappedKey: await seal(randomBytes(32), keys.browseKey, AAD.browseByDevice(deviceId)),
        auth: deviceAuth,
        authMaster: keys.authMaster,
      }),
      ctx(),
    );
    expect(reg.status).toBe(201);
    const good = await r.deviceUnlock.POST(post(a, `/api/v1/vault/devices/${deviceId}/unlock`, { auth: deviceAuth }), ctx({ id: deviceId }));
    expect(good.status).toBe(200);
    for (let i = 0; i < 5; i++) await r.deviceUnlock.POST(post(a, `/api/v1/vault/devices/${deviceId}/unlock`, { auth: hexKey() }), ctx({ id: deviceId }));
    const revoked = await r.deviceUnlock.POST(post(a, `/api/v1/vault/devices/${deviceId}/unlock`, { auth: deviceAuth }), ctx({ id: deviceId }));
    expect(revoked.status).toBe(410);

    const second = randomUUID();
    await r.devices.POST(
      post(a, "/api/v1/vault/devices", { id: second, kind: "biometric", label: "Tablet", wrappedKey: await seal(randomBytes(32), keys.browseKey, AAD.browseByDevice(second)), auth: deviceAuth, authMaster: keys.authMaster }),
      ctx(),
    );
    const newMaster = hexKey();
    const changed = await r.master.POST(
      post(a, "/api/v1/vault/master-password", {
        authMaster: keys.authMaster,
        kdf: KDF,
        saltMaster: salt(),
        newAuthMaster: newMaster,
        probe: hexKey(),
        browseKeyByMaster: await seal(randomBytes(32), keys.browseKey, AAD.browseByMaster),
      }),
      ctx(),
    );
    expect(changed.status).toBe(200);
    keys.authMaster = newMaster;
    expect((await (await r.devices.GET(a.req("/api/v1/vault/devices"), ctx())).json()).devices).toEqual([]);
    expect((await r.deviceUnlock.POST(post(a, `/api/v1/vault/devices/${second}/unlock`, { auth: deviceAuth }), ctx({ id: second }))).status).toBe(410);
  });

  it("recovers with the recovery key only", async () => {
    const wraps = await (await r.recovery.GET(a.req("/api/v1/vault/recovery"), ctx())).json();
    expect(wraps.browseKeyByRecovery).toMatch(/^sxv1\./);
    const next = { kdf: KDF, saltMaster: salt(), saltView: salt(), authMaster: hexKey(), authView: hexKey() };
    const envelopes = {
      browseKeyByMaster: await seal(randomBytes(32), keys.browseKey, AAD.browseByMaster),
      secretKeyByView: await seal(randomBytes(32), keys.secretKey, AAD.secretByView),
    };
    expect((await r.recovery.POST(post(a, "/api/v1/vault/recovery", { authRecovery: hexKey(), ...next, ...envelopes }), ctx())).status).toBe(401);
    await db.vault.update({ where: { userId: a.userId }, data: { masterFailures: 0, viewFailures: 0, lockedUntil: null } });
    expect((await r.recovery.POST(post(a, "/api/v1/vault/recovery", { authRecovery: keys.authRecovery, ...next, ...envelopes }), ctx())).status).toBe(200);
    expect((await r.unlock.POST(post(a, "/api/v1/vault/unlock", { authMaster: next.authMaster }), ctx())).status).toBe(200);
    keys.authMaster = next.authMaster;
    keys.authView = next.authView;
  });

  it("keeps one expiry event per ID document, moved on renewal", async () => {
    const docId = randomUUID();
    const doc = {
      id: docId,
      type: "passport",
      country: "IN",
      label: "Passport",
      issueDate: "2017-05-01",
      expiryDate: "2027-04-30",
      reminderDays: [180, 30],
      browseBlob: await sealJson(keys.browseKey, { holder: "A. Kumar", masked: "•••• 4567" }, AAD.idBrowse(docId)),
      secretBlob: await sealJson(keys.secretKey, { number: "Z1234567" }, AAD.idSecret(docId)),
      authView: keys.authView,
    };
    expect((await r.ids.POST(post(a, "/api/v1/ids", { ...doc, expiryDate: "2016-01-01" }), ctx())).status).toBe(400);
    expect((await r.ids.POST(post(a, "/api/v1/ids", doc), ctx())).status).toBe(201);
    const stored = await db.idDocument.findUniqueOrThrow({ where: { id: docId } });
    expect(JSON.stringify(stored)).not.toContain("Z1234567");
    expect(JSON.stringify(stored)).not.toContain("Kumar");

    const event = await db.event.findFirstOrThrow({ where: { sourceType: "id_expiry", sourceId: docId } });
    expect(event.title).toBe("Passport expires");
    expect(event.reminderMinutes).toEqual([0, 30 * 1440, 180 * 1440]);

    const newId = randomUUID();
    const renewed = await r.renew.POST(
      post(a, `/api/v1/ids/${docId}/renew`, {
        ...doc,
        id: newId,
        issueDate: "2027-03-01",
        expiryDate: "2037-02-28",
        browseBlob: await sealJson(keys.browseKey, {}, AAD.idBrowse(newId)),
        secretBlob: await sealJson(keys.secretKey, {}, AAD.idSecret(newId)),
      }),
      ctx({ id: docId }),
    );
    expect(renewed.status).toBe(201);
    expect((await renewed.json()).replacesId).toBe(docId);
    expect((await db.idDocument.findUniqueOrThrow({ where: { id: docId } })).status).toBe("renewed");
    expect(await db.event.findFirst({ where: { sourceType: "id_expiry", sourceId: docId } })).toBeNull();
    expect(await db.event.findFirst({ where: { sourceType: "id_expiry", sourceId: newId } })).not.toBeNull();

    await r.id.DELETE(a.req(`/api/v1/ids/${newId}?force=1`, { method: "DELETE" }), ctx({ id: newId }));
    expect(await db.event.findFirst({ where: { sourceType: "id_expiry", sourceId: newId } })).toBeNull();
    expect((await r.id.PATCH(b.req(`/api/v1/ids/${docId}`, { method: "PATCH", body: { version: 1, label: "x" } }), ctx({ id: docId }))).status).toBe(404);
  });

  it("deletes everything on reset", async () => {
    expect((await r.vault.DELETE(a.req("/api/v1/vault", { method: "DELETE", body: { confirm: "no" } }), ctx())).status).toBe(400);
    expect((await r.vault.DELETE(a.req("/api/v1/vault", { method: "DELETE", body: { confirm: "DELETE MY VAULT" } }), ctx())).status).toBe(200);
    expect(await db.vaultItem.count({ where: { userId: a.userId } })).toBe(0);
    expect(await db.idDocument.count({ where: { userId: a.userId } })).toBe(0);
    expect(await db.event.count({ where: { userId: a.userId, sourceType: { not: null } } })).toBe(0);
  });
});
