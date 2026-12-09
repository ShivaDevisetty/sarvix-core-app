import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { SearchHit } from "@/contract/search";
import { plainText } from "@/lib/format";
import { dbToDate, utcToZoned } from "@/lib/time";
import { loadSettings } from "@/modules/settings/server/settings";

const insensitive = (q: string) => ({ contains: q, mode: "insensitive" as const });

/** Text around the first match, for a result preview. */
export function snippet(text: string, q: string, width = 120): string {
  const plain = plainText(text);
  const at = plain.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return plain.slice(0, width);
  const start = Math.max(0, at - Math.floor(width / 3));
  return `${start > 0 ? "…" : ""}${plain.slice(start, start + width)}${start + width < plain.length ? "…" : ""}`;
}

/** Global search v1: notes, tasks, events and file names, newest first, 10 of each. */
export async function search(db: PrismaClient, userId: string, query: string): Promise<SearchHit[]> {
  const q = query.trim().slice(0, 100);
  if (q.length < 2) return [];
  const { timeZone } = await loadSettings(db, userId);

  const [notes, tasks, events, files] = await Promise.all([
    db.note.findMany({
      where: { userId, deletedAt: null, OR: [{ title: insensitive(q) }, { body: insensitive(q) }, { tags: { has: q.toLowerCase() } }] },
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
    db.task.findMany({
      where: { userId, deletedAt: null, OR: [{ title: insensitive(q) }, { notes: insensitive(q) }, { tags: { has: q.toLowerCase() } }] },
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
    db.event.findMany({
      where: { userId, deletedAt: null, OR: [{ title: insensitive(q) }, { description: insensitive(q) }, { location: insensitive(q) }] },
      orderBy: { startsAt: "desc" },
      take: 10,
    }),
    db.storedFile.findMany({
      where: { userId, deletedAt: null, hidden: false, protected: false, status: { not: "uploading" }, name: insensitive(q) },
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
  ]);

  return [
    ...notes.map((n) => ({
      type: "note" as const,
      id: n.id,
      title: n.title || snippet(n.body, q, 60) || "Untitled note",
      snippet: snippet(n.body, q),
      link: `/notes/${n.id}`,
      date: utcToZoned(n.updatedAt, timeZone).date,
    })),
    ...tasks.map((t) => ({
      type: "task" as const,
      id: t.id,
      title: t.title,
      snippet: snippet(t.notes, q) || (t.completedAt ? "Completed" : ""),
      link: `/todo?task=${t.parentId ?? t.id}`,
      date: t.dueDate ? dbToDate(t.dueDate) : null,
    })),
    ...events.map((e) => ({
      type: "event" as const,
      id: e.id,
      title: e.title,
      snippet: [e.location, snippet(e.description, q)].filter(Boolean).join(" · "),
      link: `/calendar?date=${dbToDate(e.startDate)}&event=${e.id}`,
      date: dbToDate(e.startDate),
    })),
    ...files.map((f) => ({
      type: "file" as const,
      id: f.id,
      title: f.name,
      snippet: f.status === "missing" ? "Missing from storage" : "",
      link: `/files?file=${f.id}`,
      date: utcToZoned(f.createdAt, timeZone).date,
    })),
  ];
}
