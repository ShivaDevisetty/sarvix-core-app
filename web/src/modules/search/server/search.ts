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

/**
 * Global search: notes, tasks, events, file names, trips, places, milestones,
 * goals, health report titles and your own exercises; newest first, 10 of each.
 */
export async function search(db: PrismaClient, userId: string, query: string): Promise<SearchHit[]> {
  const q = query.trim().slice(0, 100);
  if (q.length < 2) return [];
  const { timeZone } = await loadSettings(db, userId);

  const [notes, tasks, events, files, trips, places, milestones, goals, reports, exercises, txns, bills] = await Promise.all([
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
    db.trip.findMany({ where: { userId, name: insensitive(q) }, orderBy: { startDate: "desc" }, take: 10 }),
    db.place.findMany({ where: { userId, name: insensitive(q) }, orderBy: { updatedAt: "desc" }, take: 10 }),
    db.milestone.findMany({ where: { userId, title: insensitive(q) }, orderBy: { updatedAt: "desc" }, take: 10 }),
    db.goal.findMany({ where: { userId, title: insensitive(q) }, orderBy: { updatedAt: "desc" }, take: 10 }),
    // Titles only: marker values and notes are not searched.
    db.healthReport.findMany({ where: { userId, title: insensitive(q) }, orderBy: { date: "desc" }, take: 10 }),
    db.fitnessExercise.findMany({ where: { userId, name: insensitive(q) }, orderBy: { updatedAt: "desc" }, take: 10 }),
    // Payees and notes; amounts stay out of results (privacy mode hides them on screen).
    db.txn.findMany({ where: { userId, deletedAt: null, role: "main", OR: [{ payee: insensitive(q) }, { note: insensitive(q) }] }, orderBy: { date: "desc" }, take: 10 }),
    db.bill.findMany({ where: { userId, archivedAt: null, OR: [{ name: insensitive(q) }, { payee: insensitive(q) }] }, orderBy: { nextDue: "asc" }, take: 10 }),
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
    ...trips.map((t) => ({ type: "trip" as const, id: t.id, title: t.name, snippet: t.status, link: `/travel/trips/${t.id}`, date: dbToDate(t.startDate) })),
    ...places.map((p) => ({ type: "place" as const, id: p.id, title: p.name, snippet: p.status, link: "/travel", date: null })),
    ...milestones.map((m) => ({ type: "milestone" as const, id: m.id, title: m.title, snippet: m.kind.replace(/_/g, " "), link: `/journey?milestone=${m.id}`, date: m.startDate ? dbToDate(m.startDate) : null })),
    ...goals.map((g) => ({ type: "goal" as const, id: g.id, title: g.title, snippet: g.status.replace(/_/g, " "), link: "/journey", date: g.targetDate ? dbToDate(g.targetDate) : null })),
    ...reports.map((r) => ({ type: "health_report" as const, id: r.id, title: r.title, snippet: "", link: `/fitness/reports?report=${r.id}`, date: dbToDate(r.date) })),
    ...exercises.map((e) => ({ type: "exercise" as const, id: e.id, title: e.name, snippet: "Your exercise", link: "/fitness/plan", date: null })),
    ...txns.map((t) => ({ type: "transaction" as const, id: t.id, title: t.payee ?? "Transaction", snippet: t.note ? snippet(t.note, q) : "", link: `/cashflow/transactions?q=${encodeURIComponent(t.payee ?? q)}`, date: dbToDate(t.date) })),
    ...bills.map((b) => ({ type: "bill" as const, id: b.id, title: b.name, snippet: b.status === "active" ? "Next due" : b.status, link: `/cashflow/bills?bill=${b.id}`, date: dbToDate(b.nextDue) })),
  ];
}
