import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { Note, NoteInput } from "@/contract/notes";
import { syncReminders } from "@/modules/notifications/server/reminders";
import { HttpError, notFound } from "@/server/api";
import { checkVersion } from "@/server/sync";

type Row = NonNullable<Awaited<ReturnType<PrismaClient["note"]["findUnique"]>>>;

export function toNote(row: Row): Note {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    checklist: row.checklist as Note["checklist"],
    color: row.color as Note["color"],
    tags: row.tags,
    pinned: row.pinned,
    remindAt: row.remindAt?.toISOString() ?? null,
    archived: row.archivedAt !== null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const normaliseTags = (tags: string[]) => [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];

function toData(input: NoteInput) {
  const { archived, remindAt, tags, ...rest } = input;
  return {
    ...rest,
    ...(tags !== undefined ? { tags: normaliseTags(tags) } : {}),
    ...(remindAt !== undefined ? { remindAt: remindAt ? new Date(remindAt) : null } : {}),
    ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
  };
}

export async function listNotes(db: PrismaClient, userId: string, options: { view?: "active" | "archived" | "deleted"; q?: string; tag?: string } = {}) {
  const view = options.view ?? "active";
  const q = options.q?.trim();
  const rows = await db.note.findMany({
    where: {
      userId,
      deletedAt: view === "deleted" ? { not: null } : null,
      ...(view === "active" ? { archivedAt: null } : view === "archived" ? { archivedAt: { not: null } } : {}),
      ...(options.tag ? { tags: { has: options.tag.toLowerCase() } } : {}),
      ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" as const } }, { body: { contains: q, mode: "insensitive" as const } }] } : {}),
    },
    orderBy: view === "deleted" ? [{ deletedAt: "desc" }] : [{ pinned: "desc" }, { updatedAt: "desc" }],
    take: 500,
  });
  const tagRows = await db.$queryRaw<Array<{ tag: string }>>`
    SELECT DISTINCT unnest(tags) AS tag FROM notes WHERE "userId" = ${userId} AND "deletedAt" IS NULL ORDER BY 1`;
  return { notes: rows.map(toNote), tags: tagRows.map((r) => r.tag) };
}

export async function getNote(db: PrismaClient, userId: string, id: string) {
  const row = await db.note.findFirst({ where: { id, userId } });
  if (!row) throw notFound("Note");
  return row;
}

export async function createNote(db: PrismaClient, userId: string, input: NoteInput, id?: string) {
  const row = await db.note.create({ data: { ...(id ? { id } : {}), userId, ...toData(input) } });
  if (row.remindAt) await syncReminders(db, "note", row.id);
  return toNote(row);
}

export async function updateNote(db: PrismaClient, userId: string, id: string, input: NoteInput) {
  const current = await getNote(db, userId, id);
  checkVersion(current);
  if (current.deletedAt) throw new HttpError(409, "deleted", "Restore the note before editing it");
  const row = await db.note.update({ where: { id }, data: toData(input) });
  if (input.remindAt !== undefined) await syncReminders(db, "note", id);
  return toNote(row);
}

/** Moves a note to Recently Deleted, or removes it for good if it is already there. */
export async function deleteNote(db: PrismaClient, userId: string, id: string) {
  const current = await getNote(db, userId, id);
  checkVersion(current);
  if (current.deletedAt) {
    await db.note.delete({ where: { id } });
  } else {
    await db.note.update({ where: { id }, data: { deletedAt: new Date(), pinned: false } });
  }
  await syncReminders(db, "note", id);
}

export async function restoreNote(db: PrismaClient, userId: string, id: string) {
  await getNote(db, userId, id);
  const row = await db.note.update({ where: { id }, data: { deletedAt: null } });
  await syncReminders(db, "note", id);
  return toNote(row);
}

export async function duplicateNote(db: PrismaClient, userId: string, id: string) {
  const source = await getNote(db, userId, id);
  const row = await db.note.create({
    data: {
      userId,
      title: source.title ? `${source.title} (copy)` : "",
      body: source.body,
      checklist: source.checklist ?? [],
      color: source.color,
      tags: source.tags,
    },
  });
  return toNote(row);
}

/** Markdown export of one note (spec: Markdown export). */
export function noteToMarkdown(note: Note): string {
  const lines: string[] = [];
  if (note.title) lines.push(`# ${note.title}`, "");
  if (note.tags.length) lines.push(note.tags.map((t) => `#${t.replace(/\s+/g, "-")}`).join(" "), "");
  if (note.body) lines.push(note.body.trimEnd(), "");
  for (const item of note.checklist) lines.push(`- [${item.done ? "x" : " "}] ${item.text}`);
  return `${lines.join("\n").trimEnd()}\n`;
}
