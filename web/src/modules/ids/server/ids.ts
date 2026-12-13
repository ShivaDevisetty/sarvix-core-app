import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { CreateIdDocument, IdDocument, IdType, UpdateIdDocument } from "@/contract/vault";
import { syncManagedEvent } from "@/modules/calendar/server/events";
import { checkAuth, logEvent, requireVault } from "@/modules/vault/server/vault";
import { dateToDb, dbToDate } from "@/lib/time";
import { HttpError, notFound } from "@/server/api";

/**
 * My IDs (docs/adr/0014). Numbers, holder details and notes are encrypted on
 * the device under the Vault keys. The server keeps only what reminders and
 * filters need: type, country, a generic label, dates and status.
 */

type Db = PrismaClient;
type Row = NonNullable<Awaited<ReturnType<Db["idDocument"]["findUnique"]>>>;

/** Generic names used in Calendar titles: never the person's label, which may hold a name. */
export const ID_TYPE_NAMES: Record<IdType, string> = {
  passport: "Passport",
  visa: "Visa",
  driving_licence: "Driving licence",
  national_id: "National ID",
  tax_id: "Tax ID",
  residence_permit: "Residence permit",
  work_permit: "Work permit",
  immigration: "Immigration document",
  health_insurance: "Insurance card",
  voter_id: "Voter ID",
  birth_certificate: "Birth certificate",
  membership: "Membership card",
  other: "Document",
};

export function toDoc(row: Row): IdDocument {
  return {
    id: row.id,
    type: row.type as IdType,
    country: row.country,
    label: row.label,
    issueDate: row.issueDate ? dbToDate(row.issueDate) : null,
    expiryDate: row.expiryDate ? dbToDate(row.expiryDate) : null,
    lifetime: row.lifetime,
    status: row.status as IdDocument["status"],
    replacesId: row.replacesId,
    relatedIds: row.relatedIds,
    reminderDays: row.reminderDays,
    browseBlob: row.browseBlob,
    version: row.version,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function ownDoc(db: Db, userId: string, id: string) {
  const row = await db.idDocument.findFirst({ where: { id, userId } });
  if (!row) throw notFound("Document");
  return row;
}

/** One expiry event per active, dated document; none for lifetime, archived or deleted ones. */
async function syncExpiryEvent(db: Db, row: Row) {
  const active = !row.deletedAt && !row.lifetime && row.expiryDate && (row.status === "active" || row.status === "renewal_pending");
  await syncManagedEvent(
    db,
    row.userId,
    { type: "id_expiry", id: row.id },
    active
      ? { title: `${ID_TYPE_NAMES[row.type as IdType] ?? "Document"} expires`, date: dbToDate(row.expiryDate!), reminderDays: [...row.reminderDays, 0], color: "orange" }
      : null,
  );
}

function checkDates(issue: string | null | undefined, expiry: string | null | undefined) {
  if (issue && expiry && expiry < issue) throw new HttpError(400, "invalid_range", "The expiry date is before the issue date");
}

async function checkRelated(db: Db, userId: string, ids: string[] | undefined) {
  if (!ids?.length) return;
  const found = await db.idDocument.count({ where: { userId, id: { in: ids } } });
  if (found !== new Set(ids).size) throw notFound("Related document");
}

export async function listDocs(db: Db, userId: string) {
  await requireVault(db, userId);
  const rows = await db.idDocument.findMany({ where: { userId }, orderBy: [{ expiryDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] });
  return { documents: rows.map(toDoc) };
}

export async function createDoc(db: Db, userId: string, input: CreateIdDocument, replacesId: string | null = null) {
  await checkAuth(db, userId, "view", input.authView);
  checkDates(input.issueDate, input.expiryDate);
  await checkRelated(db, userId, input.relatedIds);
  if (await db.idDocument.findUnique({ where: { id: input.id } })) throw new HttpError(409, "id_taken", "A document with this id already exists");
  const row = await db.idDocument.create({
    data: {
      id: input.id,
      userId,
      type: input.type,
      country: input.country,
      label: input.label,
      issueDate: input.issueDate ? dateToDb(input.issueDate) : null,
      expiryDate: input.lifetime || !input.expiryDate ? null : dateToDb(input.expiryDate),
      lifetime: input.lifetime ?? false,
      relatedIds: input.relatedIds ?? [],
      reminderDays: input.reminderDays ?? [90, 30, 7],
      replacesId,
      browseBlob: input.browseBlob,
      secretBlob: input.secretBlob,
    },
  });
  await syncExpiryEvent(db, row);
  await logEvent(db, userId, "create", row.id, "id");
  return toDoc(row);
}

export async function updateDoc(db: Db, userId: string, id: string, input: UpdateIdDocument) {
  const current = await ownDoc(db, userId, id);
  if (input.version !== current.version) throw new HttpError(409, "version_conflict", "This document was changed on another device. Reload it and try again");
  if (input.secretBlob !== undefined) {
    if (!input.authView) throw new HttpError(401, "view_password_required", "Changing protected details needs the view password");
    await checkAuth(db, userId, "view", input.authView);
  }
  const issue = input.issueDate !== undefined ? input.issueDate : current.issueDate && dbToDate(current.issueDate);
  const expiry = input.expiryDate !== undefined ? input.expiryDate : current.expiryDate && dbToDate(current.expiryDate);
  checkDates(issue, expiry);
  await checkRelated(db, userId, input.relatedIds?.filter((r) => r !== id));
  const { version: _v, authView: _a, issueDate, expiryDate, ...rest } = input;
  void [_v, _a];
  const lifetime = input.lifetime ?? current.lifetime;
  const updated = await db.idDocument.updateMany({
    where: { id, version: current.version },
    data: {
      ...rest,
      ...(issueDate !== undefined ? { issueDate: issueDate ? dateToDb(issueDate) : null } : {}),
      ...(expiryDate !== undefined || lifetime ? { expiryDate: !lifetime && expiry ? dateToDb(expiry) : null } : {}),
      version: { increment: 1 },
    },
  });
  if (updated.count === 0) throw new HttpError(409, "version_conflict", "This document was changed on another device. Reload it and try again");
  const row = await ownDoc(db, userId, id);
  await syncExpiryEvent(db, row);
  await logEvent(db, userId, "update", id, "id");
  return toDoc(row);
}

/** Adds the replacement document and marks the old one renewed, keeping the history link. */
export async function renewDoc(db: Db, userId: string, id: string, input: CreateIdDocument) {
  const old = await ownDoc(db, userId, id);
  if (old.deletedAt) throw new HttpError(409, "deleted", "Restore the document before renewing it");
  const created = await createDoc(db, userId, input, old.id);
  const row = await db.idDocument.update({ where: { id }, data: { status: "renewed", version: { increment: 1 } } });
  await syncExpiryEvent(db, row);
  return created;
}

export async function deleteDoc(db: Db, userId: string, id: string, force: boolean) {
  const current = await ownDoc(db, userId, id);
  if (force || current.deletedAt) {
    const links = await db.fileLink.findMany({ where: { userId, module: "id", recordId: id }, select: { fileId: true } });
    await db.$transaction([
      db.storedFile.updateMany({ where: { userId, id: { in: links.map((l) => l.fileId) } }, data: { deletedAt: new Date() } }),
      db.idDocument.delete({ where: { id } }),
    ]);
    await syncManagedEvent(db, userId, { type: "id_expiry", id }, null);
  } else {
    await syncExpiryEvent(db, await db.idDocument.update({ where: { id }, data: { deletedAt: new Date(), version: { increment: 1 } } }));
  }
  await logEvent(db, userId, "delete", id, "id");
}

export async function restoreDoc(db: Db, userId: string, id: string) {
  await ownDoc(db, userId, id);
  const row = await db.idDocument.update({ where: { id }, data: { deletedAt: null, version: { increment: 1 } } });
  await syncExpiryEvent(db, row);
  return toDoc(row);
}

export async function revealDoc(db: Db, userId: string, id: string, authView: string) {
  const vault = await checkAuth(db, userId, "view", authView);
  const row = await ownDoc(db, userId, id);
  await logEvent(db, userId, "reveal", id, "id");
  return { secretKeyByView: vault.secretKeyByView, secretBlob: row.secretBlob };
}

export async function revealAllDocs(db: Db, userId: string, authView: string, purpose: string) {
  const vault = await checkAuth(db, userId, "view", authView);
  const rows = await db.idDocument.findMany({ where: { userId, deletedAt: null }, select: { id: true, secretBlob: true } });
  await logEvent(db, userId, "reveal", null, `${purpose}: ${rows.length} IDs`);
  return { secretKeyByView: vault.secretKeyByView, items: rows };
}
