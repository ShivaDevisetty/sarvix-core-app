import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  PROTECTED_MODULES,
  UPLOAD_CHUNK_SIZE,
  type AttachTo,
  type FileCategory,
  type FileDetails,
  type FileList,
  type Folder,
  type LinkModule,
  type StartUploadRequest,
  type StartUploadResponse,
  type StoredFile,
} from "@/contract/files";
import { driverFor, withStorage } from "@/modules/storage/server/connection";
import { HttpError, notFound } from "@/server/api";
import { contentMatches, ruleFor } from "../types";

const PAGE = 100;
const TRASH_DAYS = 30;

type Row = Prisma.StoredFileGetPayload<{ include: { _count: { select: { links: true } } } }>;
const withLinks = { _count: { select: { links: true } } } as const;

export function toFile(row: Row): StoredFile {
  return {
    id: row.id,
    name: row.name,
    mimeType: row.mimeType,
    category: row.category as FileCategory,
    size: Number(row.size),
    sha256: row.sha256,
    folderId: row.folderId,
    status: row.status as StoredFile["status"],
    hidden: row.hidden,
    linkCount: row._count.links,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** A file the person can act on. Protected (encrypted Vault) files only for `protectedOk` operations. */
async function getRow(db: PrismaClient, userId: string, id: string, protectedOk = false) {
  const row = await db.storedFile.findFirst({
    where: { id, userId, status: { not: "uploading" }, ...(protectedOk ? {} : { protected: false }) },
    include: withLinks,
  });
  if (!row) throw notFound("File");
  return row;
}

// --- Listing ----------------------------------------------------------------

export type ListQuery = {
  view: "all" | "recent" | "hidden" | "trash";
  folderId?: string;
  q?: string;
  category?: FileCategory;
  module?: LinkModule;
  sort: "name" | "date" | "size" | "type";
  cursor?: string;
};

export async function listFiles(db: PrismaClient, userId: string, query: ListQuery): Promise<FileList> {
  const q = query.q?.trim();
  const filtered = Boolean(q || query.category || query.module);
  const browsing = query.view === "all" && !filtered;
  const offset = Math.max(0, Number(query.cursor) || 0);

  const where: Prisma.StoredFileWhereInput = {
    userId,
    protected: false,
    status: { not: "uploading" },
    ...(query.view === "trash" ? { deletedAt: { not: null } } : { deletedAt: null, hidden: query.view === "hidden" }),
    ...(browsing ? { folderId: query.folderId ?? null } : {}),
    ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.module ? { links: { some: { module: query.module } } } : {}),
  };
  const orderBy: Prisma.StoredFileOrderByWithRelationInput[] =
    query.view === "trash"
      ? [{ deletedAt: "desc" }]
      : query.view === "recent"
        ? [{ updatedAt: "desc" }]
        : query.sort === "name"
          ? [{ name: "asc" }]
          : query.sort === "size"
            ? [{ size: "desc" }]
            : query.sort === "type"
              ? [{ category: "asc" }, { name: "asc" }]
              : [{ createdAt: "desc" }];
  const take = query.view === "recent" ? 50 : PAGE;
  const rows = await db.storedFile.findMany({ where, orderBy: [...orderBy, { id: "asc" }], skip: offset, take: take + 1, include: withLinks });
  const hasMore = query.view !== "recent" && rows.length > take;

  const folders = browsing ? await listFolders(db, userId, query.folderId ?? null) : [];
  if (browsing && query.sort === "name") folders.sort((a, b) => a.name.localeCompare(b.name));
  return {
    files: rows.slice(0, take).map(toFile),
    folders: offset === 0 ? folders : [],
    path: browsing && query.folderId ? await folderPath(db, userId, query.folderId) : [],
    nextCursor: hasMore ? String(offset + take) : null,
  };
}

export async function fileDetails(db: PrismaClient, userId: string, id: string): Promise<FileDetails> {
  const row = await getRow(db, userId, id);
  const links = await db.fileLink.findMany({ where: { fileId: id, userId }, orderBy: { createdAt: "asc" } });
  const resolved = await Promise.all(links.map((l) => describeRecord(db, userId, l.module as LinkModule, l.recordId)));
  return {
    ...toFile(row),
    provider: row.provider as FileDetails["provider"],
    folderPath: row.folderId ? await folderPath(db, userId, row.folderId) : [],
    links: resolved.filter((l) => l !== null),
  };
}

export async function duplicateGroups(db: PrismaClient, userId: string) {
  const groups = await db.storedFile.groupBy({
    by: ["sha256", "size"],
    where: { userId, status: "ready", deletedAt: null, protected: false },
    _count: { _all: true },
    having: { sha256: { _count: { gt: 1 } } },
  });
  const rows = groups.length
    ? await db.storedFile.findMany({
        where: { userId, status: "ready", deletedAt: null, protected: false, sha256: { in: groups.map((g) => g.sha256) } },
        orderBy: { createdAt: "asc" },
        include: withLinks,
      })
    : [];
  return {
    groups: groups.map((g) => ({
      sha256: g.sha256,
      size: Number(g.size),
      files: rows.filter((r) => r.sha256 === g.sha256).map(toFile),
    })),
  };
}

// --- Changing files ---------------------------------------------------------

export async function updateFile(db: PrismaClient, userId: string, id: string, input: { name?: string; folderId?: string | null; hidden?: boolean }) {
  const row = await getRow(db, userId, id);
  if (input.folderId) await getFolder(db, userId, input.folderId);
  if (input.name !== undefined && input.name !== row.name) {
    const ext = (n: string) => n.slice(n.lastIndexOf(".") + 1).toLowerCase();
    if (ruleFor(input.name) === undefined || ext(input.name) !== ext(row.name)) {
      throw new HttpError(400, "extension_changed", "Keep the file's extension when renaming it.");
    }
    // Sarvix's name is the one that counts; the provider copy follows when it can.
    if (row.providerFileId) {
      await withStorage(db, userId)
        .then(({ call }) => call((d, ctx) => d.rename(ctx, row.providerFileId!, input.name!)))
        .catch(() => undefined);
    }
  }
  const updated = await db.storedFile.update({ where: { id }, data: input, include: withLinks });
  return toFile(updated);
}

/** Moves a file to Trash. Files attached to records need `force`. */
export async function trashFile(db: PrismaClient, userId: string, id: string, force: boolean) {
  const row = await getRow(db, userId, id, true);
  if (row._count.links > 0 && !force) {
    const n = row._count.links;
    throw new HttpError(409, "file_linked", `This file is attached to ${n} item${n === 1 ? "" : "s"}. Deleting it removes it from ${n === 1 ? "that item" : "them"} too.`);
  }
  await db.storedFile.update({ where: { id }, data: { deletedAt: new Date() } });
}

export async function restoreFile(db: PrismaClient, userId: string, id: string) {
  const row = await getRow(db, userId, id);
  const folder = row.folderId ? await db.folder.findFirst({ where: { id: row.folderId, userId } }) : null;
  return toFile(await db.storedFile.update({ where: { id }, data: { deletedAt: null, folderId: folder?.id ?? null }, include: withLinks }));
}

/** Removes a file from Sarvix and sends it to the provider's own trash. */
export async function deleteForever(db: PrismaClient, userId: string, id: string) {
  const row = await getRow(db, userId, id, true);
  if (!row.deletedAt) throw new HttpError(409, "not_in_trash", "Move the file to Trash first.");
  await removeFromProvider(db, userId, row);
  await db.storedFile.delete({ where: { id } });
}

async function removeFromProvider(db: PrismaClient, userId: string, row: { provider: string; providerFileId: string | null }) {
  if (!row.providerFileId) return;
  // Leave the provider copy only when Sarvix can no longer reach it.
  const others = await db.storedFile.count({ where: { userId, providerFileId: row.providerFileId } });
  if (others > 1) return;
  const { call } = await withStorage(db, userId);
  await call((d, ctx) => d.remove(ctx, row.providerFileId!));
}

export async function copyFile(db: PrismaClient, userId: string, id: string) {
  const row = await getRow(db, userId, id);
  if (row.status !== "ready" || !row.providerFileId) throw new HttpError(409, "file_unavailable", "This file is not available to copy.");
  const name = copyName(row.name);
  const created = await db.storedFile.create({
    data: { userId, folderId: row.folderId, name, mimeType: row.mimeType, category: row.category, size: row.size, sha256: row.sha256, provider: row.provider },
  });
  try {
    const { call } = await withStorage(db, userId);
    const providerFileId = await call((d, ctx) => d.copy(ctx, row.providerFileId!, { sarvixFileId: created.id, name }));
    return toFile(await db.storedFile.update({ where: { id: created.id }, data: { providerFileId, status: "ready" }, include: withLinks }));
  } catch (error) {
    await db.storedFile.delete({ where: { id: created.id } });
    throw error;
  }
}

export function copyName(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} (copy)${name.slice(dot)}` : `${name} (copy)`;
}

/** Cron housekeeping: empties old Trash and abandoned uploads. */
export async function purgeFiles(db: PrismaClient, now = new Date()) {
  const rows = await db.storedFile.findMany({
    where: {
      OR: [
        { deletedAt: { lt: new Date(now.getTime() - TRASH_DAYS * 86_400_000) } },
        { status: "uploading", createdAt: { lt: new Date(now.getTime() - 86_400_000) } },
      ],
    },
    take: 200,
  });
  let purged = 0;
  for (const row of rows) {
    try {
      await removeFromProvider(db, row.userId, row);
    } catch {
      // Storage unreachable: drop the reference anyway; the content stays
      // in the customer's own drive.
    }
    await db.storedFile.delete({ where: { id: row.id } });
    purged++;
  }
  // Links to notes, tasks and events deleted for good.
  const orphans = await db.$executeRaw`
    DELETE FROM file_links l WHERE
      (l.module = 'note' AND NOT EXISTS (SELECT 1 FROM notes r WHERE r.id = l."recordId")) OR
      (l.module = 'task' AND NOT EXISTS (SELECT 1 FROM tasks r WHERE r.id = l."recordId")) OR
      (l.module = 'event' AND NOT EXISTS (SELECT 1 FROM events r WHERE r.id = l."recordId")) OR
      (l.module = 'vault' AND NOT EXISTS (SELECT 1 FROM vault_items r WHERE r.id = l."recordId")) OR
      (l.module = 'id' AND NOT EXISTS (SELECT 1 FROM id_documents r WHERE r.id = l."recordId"))`;
  return { files: purged, links: orphans };
}

// --- Uploads ----------------------------------------------------------------

export async function startUpload(db: PrismaClient, userId: string, input: StartUploadRequest, origin: string): Promise<StartUploadResponse> {
  const isProtected = Boolean(input.attachTo && PROTECTED_MODULES.includes(input.attachTo.module));
  const rule = isProtected ? PROTECTED_RULE : ruleFor(input.name);
  if (!rule) throw new HttpError(415, "unsupported_type", `My Files does not accept .${input.name.split(".").pop()} files.`);
  if (isProtected && !input.name.endsWith(".sxv")) {
    throw new HttpError(400, "not_encrypted", "Vault and My IDs attachments must be encrypted on the device first.");
  }
  if (input.attachTo) await assertRecord(db, userId, input.attachTo.module, input.attachTo.recordId);
  if (input.folderId) await getFolder(db, userId, input.folderId);

  if (!input.allowDuplicate && !isProtected) {
    const existing = await db.storedFile.findFirst({
      where: { userId, sha256: input.sha256, size: input.size, status: "ready", deletedAt: null },
      orderBy: { createdAt: "asc" },
    });
    if (existing) {
      if (input.attachTo) await link(db, userId, existing.id, input.attachTo);
      return { kind: "duplicate", file: toFile(await getRow(db, userId, existing.id)) };
    }
  }

  const storage = await withStorage(db, userId);
  const { conn } = storage;
  if (conn.quotaTotal !== null && conn.quotaUsed !== null && conn.quotaUsed + BigInt(input.size) > conn.quotaTotal) {
    throw new HttpError(507, "storage_full", `Your ${driverFor(conn.provider).label} does not have room for this file.`);
  }
  const folderId = isProtected ? null : (input.folderId ?? (input.attachTo ? (await moduleFolder(db, userId, input.attachTo.module)).id : null));
  const row = await db.storedFile.create({
    data: {
      userId,
      folderId,
      name: input.name,
      mimeType: rule.mime,
      category: rule.category,
      size: BigInt(input.size),
      sha256: input.sha256,
      provider: conn.provider,
      protected: isProtected,
    },
  });
  try {
    const upload = await storage.call((d, ctx) =>
      d.startUpload(ctx, { sarvixFileId: row.id, name: input.name, mimeType: rule.mime, size: input.size, origin }),
    );
    if (upload.providerFileId) await db.storedFile.update({ where: { id: row.id }, data: { providerFileId: upload.providerFileId } });
    if (input.attachTo) await db.fileLink.create({ data: { userId, fileId: row.id, ...input.attachTo } });
    const file = await db.storedFile.findUniqueOrThrow({ where: { id: row.id }, include: withLinks });
    return { kind: "upload", file: toFile(file), upload: { url: upload.url, chunkSize: UPLOAD_CHUNK_SIZE } };
  } catch (error) {
    await db.storedFile.delete({ where: { id: row.id } });
    throw error;
  }
}

/** Checks an upload the client says has finished, then makes it visible. */
export async function completeUpload(db: PrismaClient, userId: string, id: string, providerFileId: string) {
  const row = await db.storedFile.findFirst({ where: { id, userId } });
  if (!row) throw notFound("Upload");
  if (row.status !== "uploading") return toFile(await getRow(db, userId, id));
  if (row.providerFileId && row.providerFileId !== providerFileId) throw new HttpError(400, "wrong_file", "That is not this upload's file.");
  const taken = await db.storedFile.findFirst({ where: { userId, providerFileId, id: { not: id } } });
  if (taken) throw new HttpError(400, "wrong_file", "That file already belongs to another item.");

  const { call } = await withStorage(db, userId);
  const remote = await call((d, ctx) => d.getFile(ctx, providerFileId));
  if (!remote || remote.trashed) throw new HttpError(409, "upload_incomplete", "The upload has not finished yet.");
  const problem =
    remote.size !== Number(row.size)
      ? "size"
      : !remote.inRoot
        ? "folder"
        : remote.sarvixFileId !== null && remote.sarvixFileId !== row.id
          ? "owner"
          : remote.sha256 !== null && remote.sha256 !== row.sha256
            ? "checksum"
            : undefined;
  let head = new Uint8Array();
  if (!problem) {
    const response = await call((d, ctx) => d.read(ctx, providerFileId, "bytes=0-4095"));
    head = new Uint8Array(await response.arrayBuffer()).slice(0, 4096);
  }
  // Encrypted Vault and My IDs files carry the envelope header instead of a file type's signature.
  const contentOk = row.protected ? isSealedFile(head) : contentMatches(row.name, head);
  if (problem || !contentOk) {
    if (problem !== "folder" && problem !== "owner") await call((d, ctx) => d.remove(ctx, providerFileId)).catch(() => undefined);
    await db.storedFile.delete({ where: { id } });
    throw new HttpError(
      422,
      problem ? "upload_mismatch" : "content_mismatch",
      problem ? "The uploaded file does not match what was sent. Try again." : `This file's contents are not a valid .${row.name.split(".").pop()} file.`,
    );
  }
  const [updated] = await db.$transaction([
    db.storedFile.update({ where: { id }, data: { providerFileId, status: "ready" }, include: withLinks }),
    db.storageConnection.updateMany({ where: { userId, quotaUsed: { not: null } }, data: { quotaUsed: { increment: row.size } } }),
  ]);
  return toFile(updated);
}

/** Abandons an upload that failed on the client. */
export async function cancelUpload(db: PrismaClient, userId: string, id: string) {
  const row = await db.storedFile.findFirst({ where: { id, userId, status: "uploading" } });
  if (!row) return;
  if (row.provider === "dev" && row.providerFileId) await db.devStorageBlob.deleteMany({ where: { id: row.providerFileId, userId } });
  await db.storedFile.delete({ where: { id } });
}

// --- Content ----------------------------------------------------------------

/**
 * Streams a file from the provider. The response is sandboxed so nothing in
 * a document can run as Sarvix (spec: secure file preview).
 */
export async function fileContent(db: PrismaClient, userId: string, id: string, request: Request) {
  const row = await getRow(db, userId, id, true);
  if (!row.providerFileId) throw new HttpError(404, "file_missing", "This file is not in your storage any more.");
  const url = new URL(request.url);
  const range = request.headers.get("range") ?? undefined;
  const { call } = await withStorage(db, userId);
  const upstream = await call((d, ctx) => d.read(ctx, row.providerFileId!, range));
  if (upstream.status === 404) {
    await db.storedFile.update({ where: { id }, data: { status: "missing" } });
    throw new HttpError(404, "file_missing", "This file was removed from your storage outside Sarvix.");
  }
  if (!upstream.ok) throw new HttpError(502, "storage_unavailable", "Your storage did not return the file. Try again shortly.");
  if (row.status === "missing") await db.storedFile.update({ where: { id }, data: { status: "ready" } });
  if (!url.searchParams.has("thumb") && (!range || range.startsWith("bytes=0-"))) {
    await db.storedFile.update({ where: { id }, data: { lastOpenedAt: new Date() } });
  }

  const download = url.searchParams.get("download") === "1";
  const headers = new Headers({
    "content-type": row.mimeType,
    "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'",
    "cache-control": "private, max-age=3600",
    "accept-ranges": "bytes",
  });
  for (const name of ["content-length", "content-range"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status === 206 ? 206 : 200, headers });
}

// --- Folders ----------------------------------------------------------------

const MODULE_FOLDERS: Record<LinkModule, string> = {
  note: "Notes",
  task: "To-Do",
  event: "Calendar",
  vault: "Vault",
  id: "My IDs",
  workout: "Fitness",
  food_entry: "Fitness",
  body_entry: "Fitness",
  health_report: "Fitness",
  trip: "Travel",
  milestone: "My Journey",
  transaction: "Cashflow",
  bill: "Cashflow",
  debt: "Cashflow",
  asset: "Wealth",
};

/** Encrypted uploads: opaque bytes, whatever they were before encryption. */
const PROTECTED_RULE = { mime: "application/octet-stream", category: "other" } as const;

/** "SXV1" then a 12-byte IV and at least a 16-byte tag: the format sealFile writes (docs/adr/0014). */
const isSealedFile = (head: Uint8Array) => head.length >= 32 && head[0] === 0x53 && head[1] === 0x58 && head[2] === 0x56 && head[3] === 0x31;

async function getFolder(db: PrismaClient, userId: string, id: string) {
  const folder = await db.folder.findFirst({ where: { id, userId } });
  if (!folder) throw notFound("Folder");
  return folder;
}

export async function listFolders(db: PrismaClient, userId: string, parentId?: string | null): Promise<Folder[]> {
  const rows = await db.folder.findMany({
    where: { userId, ...(parentId !== undefined ? { parentId } : {}) },
    orderBy: { name: "asc" },
    include: { _count: { select: { files: { where: { deletedAt: null, protected: false, status: { not: "uploading" } } } } } },
  });
  return rows.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId, module: f.module, fileCount: f._count.files }));
}

async function folderPath(db: PrismaClient, userId: string, id: string) {
  const all = await db.folder.findMany({ where: { userId }, select: { id: true, name: true, parentId: true } });
  const byId = new Map(all.map((f) => [f.id, f]));
  const path: Array<{ id: string; name: string }> = [];
  for (let f = byId.get(id); f && path.length < 50; f = f.parentId ? byId.get(f.parentId) : undefined) path.unshift({ id: f.id, name: f.name });
  return path;
}

async function assertUniqueName(db: PrismaClient, userId: string, parentId: string | null, name: string, exceptId?: string) {
  const clash = await db.folder.findFirst({
    where: { userId, parentId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
  });
  if (clash) throw new HttpError(409, "folder_exists", `There is already a folder called “${clash.name}” here.`);
}

export async function createFolder(db: PrismaClient, userId: string, input: { name: string; parentId?: string | null }) {
  const parentId = input.parentId ?? null;
  if (parentId) await getFolder(db, userId, parentId);
  await assertUniqueName(db, userId, parentId, input.name);
  const f = await db.folder.create({ data: { userId, parentId, name: input.name } });
  return { id: f.id, name: f.name, parentId: f.parentId, module: f.module, fileCount: 0 } satisfies Folder;
}

export async function updateFolder(db: PrismaClient, userId: string, id: string, input: { name?: string; parentId?: string | null }) {
  const folder = await getFolder(db, userId, id);
  const parentId = input.parentId === undefined ? folder.parentId : input.parentId;
  if (parentId) {
    const path = await folderPath(db, userId, parentId);
    if (path.some((p) => p.id === id)) throw new HttpError(400, "folder_cycle", "A folder cannot go inside itself.");
  }
  await assertUniqueName(db, userId, parentId, input.name ?? folder.name, id);
  const f = await db.folder.update({ where: { id }, data: { name: input.name, parentId } });
  return { id: f.id, name: f.name, parentId: f.parentId, module: f.module, fileCount: 0 } satisfies Folder;
}

export async function deleteFolder(db: PrismaClient, userId: string, id: string) {
  await getFolder(db, userId, id);
  const [children, files] = await Promise.all([
    db.folder.count({ where: { userId, parentId: id } }),
    db.storedFile.count({ where: { userId, folderId: id, deletedAt: null, status: { not: "uploading" } } }),
  ]);
  if (children || files) throw new HttpError(409, "folder_not_empty", "Move or delete what is inside the folder first.");
  await db.folder.delete({ where: { id } });
}

/** The folder a module's uploads go to, created on first use. */
export async function moduleFolder(db: PrismaClient, userId: string, module: LinkModule) {
  const existing = await db.folder.findFirst({ where: { userId, module, parentId: null } });
  if (existing) return existing;
  let name = MODULE_FOLDERS[module];
  const clash = await db.folder.findFirst({ where: { userId, parentId: null, name: { equals: name, mode: "insensitive" } } });
  if (clash) name = `${name} attachments`;
  return db.folder.create({ data: { userId, name, module } });
}

// --- Attachments ------------------------------------------------------------

async function describeRecord(db: PrismaClient, userId: string, module: LinkModule, recordId: string) {
  switch (module) {
    case "note": {
      const note = await db.note.findFirst({ where: { id: recordId, userId, deletedAt: null }, select: { title: true } });
      return note ? { module, recordId, title: note.title || "Untitled note", href: `/notes/${recordId}` } : null;
    }
    case "task": {
      const task = await db.task.findFirst({ where: { id: recordId, userId, deletedAt: null }, select: { title: true } });
      return task ? { module, recordId, title: task.title, href: `/todo?task=${recordId}` } : null;
    }
    case "event": {
      const event = await db.event.findFirst({ where: { id: recordId, userId }, select: { title: true } });
      return event ? { module, recordId, title: event.title, href: `/calendar?event=${recordId}` } : null;
    }
    // Titles stay generic: Vault and My IDs names are encrypted.
    case "vault": {
      const item = await db.vaultItem.findFirst({ where: { id: recordId, userId, deletedAt: null }, select: { id: true } });
      return item ? { module, recordId, title: "Vault item", href: `/vault?item=${recordId}` } : null;
    }
    case "id": {
      const doc = await db.idDocument.findFirst({ where: { id: recordId, userId, deletedAt: null }, select: { id: true } });
      return doc ? { module, recordId, title: "ID document", href: `/ids?doc=${recordId}` } : null;
    }
    case "workout": {
      const w = await db.workoutSession.findFirst({ where: { id: recordId, userId }, select: { data: true } });
      return w ? { module, recordId, title: (w.data as { name?: string }).name ?? "Workout", href: `/fitness/workouts?session=${recordId}` } : null;
    }
    case "food_entry": {
      const f = await db.foodEntry.findFirst({ where: { id: recordId, userId }, select: { data: true } });
      return f ? { module, recordId, title: (f.data as { name?: string }).name ?? "Meal", href: "/fitness/nutrition" } : null;
    }
    // Body and health titles stay generic in file lists and search.
    case "body_entry": {
      const b = await db.bodyEntry.findFirst({ where: { id: recordId, userId }, select: { id: true } });
      return b ? { module, recordId, title: "Progress photo", href: "/fitness/body" } : null;
    }
    case "health_report": {
      const r = await db.healthReport.findFirst({ where: { id: recordId, userId }, select: { kind: true } });
      return r ? { module, recordId, title: "Health report", href: `/fitness/reports?report=${recordId}` } : null;
    }
    case "trip": {
      const t = await db.trip.findFirst({ where: { id: recordId, userId }, select: { name: true } });
      return t ? { module, recordId, title: t.name, href: `/travel/trips/${recordId}` } : null;
    }
    case "milestone": {
      const m = await db.milestone.findFirst({ where: { id: recordId, userId }, select: { title: true } });
      return m ? { module, recordId, title: m.title, href: `/journey?milestone=${recordId}` } : null;
    }
    // Receipts and statements. Titles carry no amounts.
    case "transaction": {
      const t = await db.txn.findFirst({ where: { id: recordId, userId, deletedAt: null }, select: { payee: true, date: true } });
      return t ? { module, recordId, title: t.payee ?? `Transaction on ${t.date.toISOString().slice(0, 10)}`, href: `/cashflow/transactions?q=${encodeURIComponent(t.payee ?? "")}` } : null;
    }
    case "bill": {
      const b = await db.bill.findFirst({ where: { id: recordId, userId }, select: { name: true } });
      return b ? { module, recordId, title: b.name, href: `/cashflow/bills?bill=${recordId}` } : null;
    }
    case "debt": {
      const d = await db.debt.findFirst({ where: { id: recordId, userId }, select: { counterparty: true } });
      return d ? { module, recordId, title: d.counterparty, href: `/cashflow/debts?debt=${recordId}` } : null;
    }
    case "asset": {
      const a = await db.asset.findFirst({ where: { id: recordId, userId }, select: { name: true } });
      return a ? { module, recordId, title: a.name, href: "/wealth" } : null;
    }
  }
}

async function assertRecord(db: PrismaClient, userId: string, module: LinkModule, recordId: string) {
  if (!(await describeRecord(db, userId, module, recordId))) throw notFound("Item to attach to");
}

export async function listAttachments(db: PrismaClient, userId: string, module: LinkModule, recordId: string) {
  await assertRecord(db, userId, module, recordId);
  const rows = await db.storedFile.findMany({
    where: { userId, deletedAt: null, status: { not: "uploading" }, links: { some: { module, recordId } } },
    orderBy: { createdAt: "asc" },
    include: withLinks,
  });
  return { files: rows.map(toFile) };
}

export async function link(db: PrismaClient, userId: string, fileId: string, to: AttachTo) {
  const row = await getRow(db, userId, fileId, true);
  if (row.protected && !PROTECTED_MODULES.includes(to.module)) throw notFound("File");
  await assertRecord(db, userId, to.module, to.recordId);
  await db.fileLink.upsert({
    where: { fileId_module_recordId: { fileId, module: to.module, recordId: to.recordId } },
    create: { userId, fileId, ...to },
    update: {},
  });
}

export async function unlink(db: PrismaClient, userId: string, fileId: string, to: AttachTo) {
  await db.fileLink.deleteMany({ where: { userId, fileId, module: to.module, recordId: to.recordId } });
}
