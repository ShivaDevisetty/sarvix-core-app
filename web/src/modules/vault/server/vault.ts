import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type {
  CreateVaultItem,
  UpdateVaultItem,
  VaultItem,
  VaultSettings,
  VaultSetupRequest,
  VaultStatus,
} from "@/contract/vault";
import { syncManagedEvent } from "@/modules/calendar/server/events";
import { addDays, dateToDb, dbToDate } from "@/lib/time";
import { HttpError, notFound } from "@/server/api";

/**
 * Vault server (docs/adr/0014). It stores envelopes it cannot open and
 * checks password-derived auth keys by their SHA-256, to rate-limit and audit
 * attempts. Nothing here ever sees a password, a data key or a secret.
 */

type Db = PrismaClient;
type VaultRow = NonNullable<Awaited<ReturnType<Db["vault"]["findUnique"]>>>;
type ItemRow = NonNullable<Awaited<ReturnType<Db["vaultItem"]["findUnique"]>>>;

export const MAX_FAILURES = 5;
export const LOCKOUT_MINUTES = 15;
const TRASH_DAYS = 30;

export const DEFAULT_SETTINGS: VaultSettings = {
  autoLockMinutes: 5,
  clipboardSeconds: 30,
  historyKeep: 5,
  backupReminderDays: 30,
  idWarningDays: 90,
};

export const hashAuth = (authHex: string) => createHash("sha256").update(Buffer.from(authHex, "hex")).digest("hex");

function sameHash(a: string, b: string) {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function logEvent(db: Db, userId: string, kind: string, recordId?: string | null, detail = "") {
  await db.vaultEvent.create({ data: { userId, kind, recordId: recordId ?? null, detail } });
}

const settingsOf = (row: VaultRow): VaultSettings => ({
  autoLockMinutes: row.autoLockMinutes,
  clipboardSeconds: row.clipboardSeconds,
  historyKeep: row.historyKeep,
  backupReminderDays: row.backupReminderDays,
  idWarningDays: row.idWarningDays,
});

export async function getStatus(db: Db, userId: string): Promise<VaultStatus> {
  const row = await db.vault.findUnique({ where: { userId } });
  if (!row) {
    return {
      exists: false,
      kdf: null,
      saltMaster: null,
      saltView: null,
      recoveryConfirmed: false,
      settings: DEFAULT_SETTINGS,
      lastBackupAt: null,
      lockedUntil: null,
    };
  }
  return {
    exists: true,
    kdf: row.kdf as VaultStatus["kdf"],
    saltMaster: row.saltMaster,
    saltView: row.saltView,
    recoveryConfirmed: row.recoveryConfirmedAt !== null,
    settings: settingsOf(row),
    lastBackupAt: row.lastBackupAt?.toISOString() ?? null,
    lockedUntil: row.lockedUntil && row.lockedUntil > new Date() ? row.lockedUntil.toISOString() : null,
  };
}

export async function requireVault(db: Db, userId: string) {
  const row = await db.vault.findUnique({ where: { userId } });
  if (!row) throw new HttpError(404, "no_vault", "Set up the Vault first");
  return row;
}

export async function createVault(db: Db, userId: string, input: VaultSetupRequest) {
  if (input.authMaster === input.authView) throw new HttpError(400, "same_passwords", "The view password must differ from the master password");
  if (await db.vault.findUnique({ where: { userId } })) throw new HttpError(409, "vault_exists", "The Vault is already set up");
  await db.vault.create({
    data: {
      userId,
      kdf: input.kdf,
      saltMaster: input.saltMaster,
      saltView: input.saltView,
      authMasterHash: hashAuth(input.authMaster),
      authViewHash: hashAuth(input.authView),
      authRecoveryHash: hashAuth(input.authRecovery),
      browseKeyByMaster: input.browseKeyByMaster,
      secretKeyByView: input.secretKeyByView,
      browseKeyByRecovery: input.browseKeyByRecovery,
      secretKeyByRecovery: input.secretKeyByRecovery,
    },
  });
  return getStatus(db, userId);
}

export async function confirmRecovery(db: Db, userId: string) {
  await requireVault(db, userId);
  await db.vault.update({ where: { userId }, data: { recoveryConfirmedAt: new Date() } });
}

/**
 * Checks a master or view auth key. Five wrong tries in a row (either
 * password) lock the Vault for 15 minutes and raise a notification.
 */
export async function checkAuth(db: Db, userId: string, which: "master" | "view", authHex: string): Promise<VaultRow> {
  const row = await requireVault(db, userId);
  const now = new Date();
  if (row.lockedUntil && row.lockedUntil > now) {
    throw new HttpError(423, "vault_locked", `Too many wrong passwords. Try again after ${row.lockedUntil.toISOString()}`);
  }
  const expected = which === "master" ? row.authMasterHash : row.authViewHash;
  if (sameHash(hashAuth(authHex), expected)) {
    if (row.masterFailures || row.viewFailures) {
      await db.vault.update({ where: { userId }, data: { masterFailures: 0, viewFailures: 0, lockedUntil: null } });
    }
    return row;
  }
  const failures = row.masterFailures + row.viewFailures + 1;
  const lock = failures >= MAX_FAILURES;
  await db.vault.update({
    where: { userId },
    data: {
      ...(which === "master" ? { masterFailures: { increment: 1 } } : { viewFailures: { increment: 1 } }),
      ...(lock ? { lockedUntil: new Date(now.getTime() + LOCKOUT_MINUTES * 60_000), masterFailures: 0, viewFailures: 0 } : {}),
    },
  });
  await logEvent(db, userId, which === "master" ? "unlock_failed" : "view_failed");
  if (lock) {
    await logEvent(db, userId, "lockout");
    await db.notification.create({
      data: {
        userId,
        kind: "system",
        title: "Vault locked after wrong passwords",
        body: `${MAX_FAILURES} wrong Vault passwords in a row. It is locked for ${LOCKOUT_MINUTES} minutes. If this was not you, change your account password.`,
        link: "/vault?view=activity",
      },
    });
  }
  throw new HttpError(401, which === "master" ? "wrong_master_password" : "wrong_view_password", "Wrong password");
}

export async function unlock(db: Db, userId: string, authMaster: string) {
  const row = await checkAuth(db, userId, "master", authMaster);
  await logEvent(db, userId, "unlock");
  return { browseKeyByMaster: row.browseKeyByMaster };
}

export async function verifyView(db: Db, userId: string, authView: string) {
  const row = await checkAuth(db, userId, "view", authView);
  return { secretKeyByView: row.secretKeyByView };
}

export async function changeMaster(
  db: Db,
  userId: string,
  input: { authMaster: string; kdf: object; saltMaster: string; newAuthMaster: string; probe: string; browseKeyByMaster: string },
) {
  const row = await checkAuth(db, userId, "master", input.authMaster);
  if (sameHash(hashAuth(input.probe), row.authViewHash)) {
    throw new HttpError(400, "same_passwords", "The master password must differ from the view password");
  }
  await db.$transaction([
    db.vault.update({
      where: { userId },
      data: { kdf: input.kdf, saltMaster: input.saltMaster, authMasterHash: hashAuth(input.newAuthMaster), browseKeyByMaster: input.browseKeyByMaster },
    }),
    revokeAllQuery(db, userId),
  ]);
  await logEvent(db, userId, "master_change");
}

export async function changeView(
  db: Db,
  userId: string,
  input: { authView: string; saltView: string; newAuthView: string; probe: string; secretKeyByView: string },
) {
  const row = await checkAuth(db, userId, "view", input.authView);
  if (sameHash(hashAuth(input.probe), row.authMasterHash)) {
    throw new HttpError(400, "same_passwords", "The view password must differ from the master password");
  }
  await db.vault.update({
    where: { userId },
    data: { saltView: input.saltView, authViewHash: hashAuth(input.newAuthView), secretKeyByView: input.secretKeyByView },
  });
  await logEvent(db, userId, "view_change");
}

export async function recoveryWraps(db: Db, userId: string) {
  const row = await requireVault(db, userId);
  return { browseKeyByRecovery: row.browseKeyByRecovery, secretKeyByRecovery: row.secretKeyByRecovery };
}

/** Issues a new recovery key (the old one stops working). Needs the view password. */
export async function replaceRecovery(
  db: Db,
  userId: string,
  input: { authView: string; authRecovery: string; browseKeyByRecovery: string; secretKeyByRecovery: string },
) {
  await checkAuth(db, userId, "view", input.authView);
  await db.vault.update({
    where: { userId },
    data: {
      authRecoveryHash: hashAuth(input.authRecovery),
      browseKeyByRecovery: input.browseKeyByRecovery,
      secretKeyByRecovery: input.secretKeyByRecovery,
      recoveryConfirmedAt: null,
    },
  });
  await logEvent(db, userId, "recover", null, "new recovery key");
}

/** Replaces both passwords using the recovery key. Every quick-unlock device is revoked. */
export async function recover(
  db: Db,
  userId: string,
  input: {
    authRecovery: string;
    kdf: object;
    saltMaster: string;
    saltView: string;
    authMaster: string;
    authView: string;
    browseKeyByMaster: string;
    secretKeyByView: string;
  },
) {
  const row = await requireVault(db, userId);
  if (row.lockedUntil && row.lockedUntil > new Date()) throw new HttpError(423, "vault_locked", "Too many attempts. Try again later");
  if (!sameHash(hashAuth(input.authRecovery), row.authRecoveryHash)) {
    await checkAuth(db, userId, "master", "00".repeat(32)).catch(() => undefined); // counts as a failure
    throw new HttpError(401, "wrong_recovery_key", "That recovery key does not match this Vault");
  }
  if (input.authMaster === input.authView) throw new HttpError(400, "same_passwords", "The view password must differ from the master password");
  await db.$transaction([
    db.vault.update({
      where: { userId },
      data: {
        kdf: input.kdf,
        saltMaster: input.saltMaster,
        saltView: input.saltView,
        authMasterHash: hashAuth(input.authMaster),
        authViewHash: hashAuth(input.authView),
        browseKeyByMaster: input.browseKeyByMaster,
        secretKeyByView: input.secretKeyByView,
        masterFailures: 0,
        viewFailures: 0,
        lockedUntil: null,
      },
    }),
    revokeAllQuery(db, userId),
  ]);
  await logEvent(db, userId, "recover");
}

export async function updateSettings(db: Db, userId: string, input: Partial<VaultSettings>) {
  await requireVault(db, userId);
  const row = await db.vault.update({ where: { userId }, data: input });
  if (input.backupReminderDays !== undefined) await syncBackupEvent(db, userId);
  return settingsOf(row);
}

/** Deletes the Vault, every item and every My IDs document. Used when both passwords and the recovery key are lost. */
export async function resetVault(db: Db, userId: string) {
  const [items, docs] = await Promise.all([
    db.vaultItem.findMany({ where: { userId }, select: { id: true } }),
    db.idDocument.findMany({ where: { userId }, select: { id: true } }),
  ]);
  for (const item of items) await syncManagedEvent(db, userId, { type: "vault_review", id: item.id }, null);
  for (const doc of docs) await syncManagedEvent(db, userId, { type: "id_expiry", id: doc.id }, null);
  await syncManagedEvent(db, userId, { type: "vault_backup", id: userId }, null);
  const protectedFiles = await db.fileLink.findMany({ where: { userId, module: { in: ["vault", "id"] } }, select: { fileId: true } });
  await db.$transaction([
    db.storedFile.updateMany({ where: { userId, id: { in: protectedFiles.map((f) => f.fileId) } }, data: { deletedAt: new Date() } }),
    db.vaultItem.deleteMany({ where: { userId } }),
    db.vaultCollection.deleteMany({ where: { userId } }),
    db.idDocument.deleteMany({ where: { userId } }),
    db.vaultDevice.deleteMany({ where: { userId } }),
    db.vaultEvent.deleteMany({ where: { userId } }),
    db.vault.delete({ where: { userId } }),
  ]);
}

// --- Items -----------------------------------------------------------------------

export function toItem(row: ItemRow): VaultItem {
  return {
    id: row.id,
    category: row.category as VaultItem["category"],
    collectionId: row.collectionId,
    favorite: row.favorite,
    archived: row.archived,
    browseBlob: row.browseBlob,
    version: row.version,
    reviewAt: row.reviewAt ? dbToDate(row.reviewAt) : null,
    reviewEveryDays: row.reviewEveryDays,
    passwordChangedAt: row.passwordChangedAt?.toISOString() ?? null,
    lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function ownItem(db: Db, userId: string, id: string) {
  const row = await db.vaultItem.findFirst({ where: { id, userId } });
  if (!row) throw notFound("Vault item");
  return row;
}

async function ownCollection(db: Db, userId: string, id: string | null | undefined) {
  if (!id) return;
  if (!(await db.vaultCollection.findFirst({ where: { id, userId } }))) throw notFound("Collection");
}

async function syncReviewEvent(db: Db, row: ItemRow) {
  const active = !row.deletedAt && !row.archived && row.reviewAt;
  await syncManagedEvent(
    db,
    row.userId,
    { type: "vault_review", id: row.id },
    active ? { title: "Password review due", date: dbToDate(row.reviewAt!), reminderDays: [7, 0], color: "purple" } : null,
  );
}

/** One Calendar event reminds about the next backup, `backupReminderDays` after the last. */
export async function syncBackupEvent(db: Db, userId: string) {
  const row = await db.vault.findUnique({ where: { userId } });
  const due =
    row && row.backupReminderDays > 0 && (await db.vaultItem.count({ where: { userId, deletedAt: null } })) > 0
      ? addDays(dbToDate(row.lastBackupAt ?? row.createdAt), row.backupReminderDays)
      : null;
  await syncManagedEvent(db, userId, { type: "vault_backup", id: userId }, due ? { title: "Vault backup due", date: due, reminderDays: [0], color: "purple" } : null);
}

export async function listItems(db: Db, userId: string) {
  await requireVault(db, userId);
  const rows = await db.vaultItem.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } });
  return { items: rows.map(toItem) };
}

export async function createItems(db: Db, userId: string, authView: string, inputs: Omit<CreateVaultItem, "authView">[], kind: "create" | "import" = "create") {
  await checkAuth(db, userId, "view", authView);
  for (const input of inputs) await ownCollection(db, userId, input.collectionId);
  const existing = await db.vaultItem.count({ where: { id: { in: inputs.map((i) => i.id) } } });
  if (existing) throw new HttpError(409, "id_taken", "An item with this id already exists");
  const now = new Date();
  const rows = await db.vaultItem.createManyAndReturn({
    data: inputs.map((input) => ({
      id: input.id,
      userId,
      category: input.category,
      collectionId: input.collectionId ?? null,
      favorite: input.favorite ?? false,
      browseBlob: input.browseBlob,
      secretBlob: input.secretBlob,
      reviewAt: input.reviewAt ? dateToDb(input.reviewAt) : null,
      reviewEveryDays: input.reviewEveryDays ?? null,
      passwordChangedAt: now,
    })),
  });
  for (const row of rows) await syncReviewEvent(db, row);
  await syncBackupEvent(db, userId);
  if (kind === "import") await logEvent(db, userId, "import", null, `${rows.length} items`);
  else for (const row of rows) await logEvent(db, userId, "create", row.id);
  return rows.map(toItem);
}

export async function updateItem(db: Db, userId: string, id: string, input: UpdateVaultItem) {
  const current = await ownItem(db, userId, id);
  if (input.version !== current.version) {
    throw new HttpError(409, "version_conflict", "This item was changed on another device. Reload it and try again");
  }
  if (input.secretBlob !== undefined) {
    if (!input.authView) throw new HttpError(401, "view_password_required", "Changing secrets needs the view password");
    await checkAuth(db, userId, "view", input.authView);
  }
  await ownCollection(db, userId, input.collectionId);
  const { version: _v, authView: _a, passwordChanged, reviewAt, ...rest } = input;
  void [_v, _a];
  const updated = await db.vaultItem.updateMany({
    where: { id, version: current.version },
    data: {
      ...rest,
      ...(reviewAt !== undefined ? { reviewAt: reviewAt ? dateToDb(reviewAt) : null } : {}),
      ...(passwordChanged ? { passwordChangedAt: new Date() } : {}),
      version: { increment: 1 },
    },
  });
  if (updated.count === 0) throw new HttpError(409, "version_conflict", "This item was changed on another device. Reload it and try again");
  const row = await ownItem(db, userId, id);
  await syncReviewEvent(db, row);
  await logEvent(db, userId, passwordChanged ? "password_change" : "update", id);
  return toItem(row);
}

/** Marks a review done: the next review moves on by the item's interval. */
export async function markReviewed(db: Db, userId: string, id: string, today: string) {
  const current = await ownItem(db, userId, id);
  const next = current.reviewEveryDays ? dateToDb(addDays(today, current.reviewEveryDays)) : null;
  const row = await db.vaultItem.update({ where: { id }, data: { reviewAt: next, version: { increment: 1 } } });
  await syncReviewEvent(db, row);
  return toItem(row);
}

export async function deleteItem(db: Db, userId: string, id: string, force: boolean) {
  const current = await ownItem(db, userId, id);
  if (force || current.deletedAt) {
    const links = await db.fileLink.findMany({ where: { userId, module: "vault", recordId: id }, select: { fileId: true } });
    await db.$transaction([
      db.storedFile.updateMany({ where: { userId, id: { in: links.map((l) => l.fileId) } }, data: { deletedAt: new Date() } }),
      db.vaultItem.delete({ where: { id } }),
    ]);
    await syncManagedEvent(db, userId, { type: "vault_review", id }, null);
  } else {
    await syncReviewEvent(db, await db.vaultItem.update({ where: { id }, data: { deletedAt: new Date(), version: { increment: 1 } } }));
  }
  await syncBackupEvent(db, userId);
  await logEvent(db, userId, "delete", id);
}

export async function restoreItem(db: Db, userId: string, id: string) {
  await ownItem(db, userId, id);
  const row = await db.vaultItem.update({ where: { id }, data: { deletedAt: null, version: { increment: 1 } } });
  await syncReviewEvent(db, row);
  await logEvent(db, userId, "restore", id);
  return toItem(row);
}

/** The one way to get a secret blob: with the view password, and logged. */
export async function revealItem(db: Db, userId: string, id: string, authView: string) {
  const vault = await checkAuth(db, userId, "view", authView);
  const row = await ownItem(db, userId, id);
  await db.vaultItem.update({ where: { id }, data: { lastOpenedAt: new Date() } });
  await logEvent(db, userId, "reveal", id);
  return { secretKeyByView: vault.secretKeyByView, secretBlob: row.secretBlob };
}

/** For the security check, backups and full exports. */
export async function revealAll(db: Db, userId: string, authView: string, purpose: string) {
  const vault = await checkAuth(db, userId, "view", authView);
  const rows = await db.vaultItem.findMany({ where: { userId, deletedAt: null }, select: { id: true, secretBlob: true } });
  await logEvent(db, userId, "reveal", null, `${purpose}: ${rows.length} items`);
  return { secretKeyByView: vault.secretKeyByView, items: rows };
}

/** Deletes items left in Trash for 30 days. Called by the hourly cleanup. */
export async function purgeVaultTrash(db: Db, now = new Date()) {
  const cutoff = new Date(now.getTime() - TRASH_DAYS * 86_400_000);
  const rows = await db.vaultItem.findMany({ where: { deletedAt: { lt: cutoff } }, select: { id: true, userId: true } });
  for (const row of rows) await deleteItem(db, row.userId, row.id, true);
  return rows.length;
}

// --- Collections ----------------------------------------------------------------

export async function listCollections(db: Db, userId: string) {
  const rows = await db.vaultCollection.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  return { collections: rows.map((r) => ({ id: r.id, nameBlob: r.nameBlob })) };
}

export async function createCollection(db: Db, userId: string, input: { id: string; nameBlob: string }) {
  await requireVault(db, userId);
  if ((await db.vaultCollection.count({ where: { userId } })) >= 100) throw new HttpError(400, "too_many", "You can have up to 100 collections");
  const row = await db.vaultCollection.create({ data: { id: input.id, userId, nameBlob: input.nameBlob } });
  return { id: row.id, nameBlob: row.nameBlob };
}

export async function renameCollection(db: Db, userId: string, id: string, nameBlob: string) {
  await ownCollection(db, userId, id);
  const row = await db.vaultCollection.update({ where: { id }, data: { nameBlob } });
  return { id: row.id, nameBlob: row.nameBlob };
}

export async function deleteCollection(db: Db, userId: string, id: string) {
  await ownCollection(db, userId, id);
  await db.vaultCollection.delete({ where: { id } });
}

// --- Devices --------------------------------------------------------------------

const revokeAllQuery = (db: Db, userId: string) =>
  db.vaultDevice.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), wrappedKey: null, authHash: null } });

export async function listDevices(db: Db, userId: string) {
  const rows = await db.vaultDevice.findMany({ where: { userId, revokedAt: null }, orderBy: { createdAt: "asc" } });
  return {
    devices: rows.map((d) => ({
      id: d.id,
      kind: d.kind as "passkey" | "biometric" | "pin",
      label: d.label,
      credentialId: d.credentialId,
      lastUsedAt: d.lastUsedAt?.toISOString() ?? null,
      createdAt: d.createdAt.toISOString(),
    })),
  };
}

export async function registerDevice(
  db: Db,
  userId: string,
  input: { id: string; kind: string; label: string; credentialId?: string | null; wrappedKey: string; auth: string; authMaster: string },
) {
  await checkAuth(db, userId, "master", input.authMaster);
  if ((await db.vaultDevice.count({ where: { userId, revokedAt: null } })) >= 20) {
    throw new HttpError(400, "too_many_devices", "Remove a device before adding another");
  }
  await db.vaultDevice.create({
    data: {
      id: input.id,
      userId,
      kind: input.kind,
      label: input.label,
      credentialId: input.credentialId ?? null,
      wrappedKey: input.wrappedKey,
      authHash: hashAuth(input.auth),
    },
  });
  await logEvent(db, userId, "device_add", input.id, `${input.kind}: ${input.label}`);
  return (await listDevices(db, userId)).devices.find((d) => d.id === input.id)!;
}

/**
 * Releases a device's wrapped browse key to whoever proves the device key
 * (and PIN). Five wrong tries revoke that device.
 */
export async function unlockWithDevice(db: Db, userId: string, deviceId: string, auth: string) {
  await requireVault(db, userId);
  const device = await db.vaultDevice.findFirst({ where: { id: deviceId, userId } });
  if (!device || device.revokedAt || !device.wrappedKey || !device.authHash) {
    throw new HttpError(410, "device_revoked", "Quick unlock was turned off for this device. Use the master password");
  }
  if (!sameHash(hashAuth(auth), device.authHash)) {
    const failures = device.pinFailures + 1;
    const revoke = failures >= MAX_FAILURES;
    await db.vaultDevice.update({
      where: { id: deviceId },
      data: revoke ? { pinFailures: failures, revokedAt: new Date(), wrappedKey: null, authHash: null } : { pinFailures: failures },
    });
    await logEvent(db, userId, revoke ? "device_revoke" : "device_failed", deviceId, revoke ? "too many wrong PINs" : "");
    throw new HttpError(401, revoke ? "device_revoked" : "wrong_pin", revoke ? "Too many wrong tries. Use the master password" : "Wrong PIN");
  }
  await db.vaultDevice.update({ where: { id: deviceId }, data: { pinFailures: 0, lastUsedAt: new Date() } });
  await logEvent(db, userId, "unlock", deviceId, device.kind);
  return { wrappedKey: device.wrappedKey };
}

export async function revokeDevice(db: Db, userId: string, id: string) {
  const device = await db.vaultDevice.findFirst({ where: { id, userId } });
  if (!device) throw notFound("Device");
  await db.vaultDevice.update({ where: { id }, data: { revokedAt: new Date(), wrappedKey: null, authHash: null } });
  await logEvent(db, userId, "device_revoke", id, device.label);
}

export async function revokeAllDevices(db: Db, userId: string) {
  const result = await revokeAllQuery(db, userId);
  await logEvent(db, userId, "device_revoke", null, `all (${result.count})`);
}

// --- History, backups, alerts -----------------------------------------------------

export async function listEvents(db: Db, userId: string) {
  const rows = await db.vaultEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 200 });
  return {
    events: rows.map((e) => ({
      id: e.id,
      kind: e.kind as never,
      recordId: e.recordId,
      detail: e.detail,
      createdAt: e.createdAt.toISOString(),
    })),
  };
}

export async function recordEvent(db: Db, userId: string, input: { kind: string; recordId?: string; detail?: string }) {
  await requireVault(db, userId);
  await logEvent(db, userId, input.kind, input.recordId, input.detail ?? "");
  if (input.kind === "backup") {
    await db.vault.update({ where: { userId }, data: { lastBackupAt: new Date() } });
    await syncBackupEvent(db, userId);
  }
}

/** The device ran the security check; the server only hears counts. */
export async function securityAlert(db: Db, userId: string, counts: { weak: number; reused: number; breached: number }) {
  await requireVault(db, userId);
  const parts = [
    counts.breached && `${counts.breached} found in known breaches`,
    counts.reused && `${counts.reused} reused`,
    counts.weak && `${counts.weak} weak`,
  ].filter(Boolean);
  if (!parts.length) return;
  const since = new Date(Date.now() - 86_400_000);
  const recent = await db.notification.findFirst({ where: { userId, sourceType: "vault_security", createdAt: { gt: since } } });
  if (recent) return;
  await db.notification.create({
    data: {
      userId,
      kind: "system",
      title: "Some Vault passwords need attention",
      body: `${parts.join(", ")}. Open the Vault security check to fix them.`,
      link: "/vault?view=security",
      sourceType: "vault_security",
      sourceId: userId,
    },
  });
}
