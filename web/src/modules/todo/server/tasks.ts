import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { BulkTaskRequest, Task, TaskInput, TASK_VIEWS } from "@/contract/todo";
import { nextOccurrenceAfter, type Recurrence } from "@/lib/recurrence";
import { addDays, dateToDb, dbToDate, daysBetween, utcToZoned, zonedToUtc } from "@/lib/time";
import { syncReminders } from "@/modules/notifications/server/reminders";
import { loadSettings } from "@/modules/settings/server/settings";
import { HttpError, notFound } from "@/server/api";
import { checkVersion } from "@/server/sync";

type Row = NonNullable<Awaited<ReturnType<PrismaClient["task"]["findUnique"]>>>;
type View = (typeof TASK_VIEWS)[number];

const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

type Clock = { today: string; time: string };

const isOverdue = (row: Row, clock: Clock) =>
  !row.completedAt && !!row.dueDate && (dbToDate(row.dueDate) < clock.today || (dbToDate(row.dueDate) === clock.today && !!row.dueTime && row.dueTime < clock.time));

function fields(row: Row, clock: Clock) {
  return {
    id: row.id,
    parentId: row.parentId,
    title: row.title,
    notes: row.notes,
    priority: row.priority as Task["priority"],
    tags: row.tags,
    startDate: row.startDate ? dbToDate(row.startDate) : null,
    dueDate: row.dueDate ? dbToDate(row.dueDate) : null,
    dueTime: row.dueTime,
    inMyDay: !!row.myDayDate && dbToDate(row.myDayDate) === clock.today,
    remindAt: row.remindAt?.toISOString() ?? null,
    recurrence: (row.recurrence as Task["recurrence"]) ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toTask(row: Row & { subtasks?: Row[] }, clock: Clock): Task {
  const subtasks = (row.subtasks ?? []).filter((s) => !s.deletedAt).sort((a, b) => a.position - b.position || +a.createdAt - +b.createdAt);
  return { ...fields(row, clock), subtasks: subtasks.map((s) => fields(s, clock)), overdue: isOverdue(row, clock) };
}

export async function clockFor(db: PrismaClient, userId: string, now = new Date()) {
  const { timeZone } = await loadSettings(db, userId);
  const local = utcToZoned(now, timeZone);
  return { timeZone, today: local.date, time: local.time };
}

function viewWhere(view: View, today: string): Prisma.TaskWhereInput {
  const open = { completedAt: null, deletedAt: null };
  const t = dateToDb(today);
  switch (view) {
    case "myday":
      return { deletedAt: null, myDayDate: t };
    case "inbox":
      return { ...open, dueDate: null };
    case "today":
      return { ...open, dueDate: { lte: t } };
    case "upcoming":
      return { ...open, dueDate: { gt: t } };
    case "overdue":
      return { ...open, dueDate: { lt: t } };
    case "completed":
      return { deletedAt: null, completedAt: { not: null } };
    case "deleted":
      return { deletedAt: { not: null } };
    default:
      return open;
  }
}

const VIEWS: View[] = ["myday", "inbox", "today", "upcoming", "overdue", "all", "completed", "deleted"];

export async function listTasks(db: PrismaClient, userId: string, options: { view?: View; q?: string; tag?: string } = {}) {
  const clock = await clockFor(db, userId);
  const view = options.view ?? "all";
  const q = options.q?.trim();
  const rows = await db.task.findMany({
    where: {
      userId,
      parentId: null,
      ...viewWhere(view, clock.today),
      ...(options.tag ? { tags: { has: options.tag.toLowerCase() } } : {}),
      ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" as const } }, { notes: { contains: q, mode: "insensitive" as const } }] } : {}),
    },
    include: { subtasks: true },
    orderBy: view === "completed" ? { completedAt: "desc" } : view === "deleted" ? { deletedAt: "desc" } : { createdAt: "desc" },
    take: 500,
  });

  if (view !== "completed" && view !== "deleted") {
    // Open first; then by due date (none last), priority, newest.
    rows.sort(
      (a, b) =>
        Number(!!a.completedAt) - Number(!!b.completedAt) ||
        (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity) ||
        (a.dueTime ?? "99").localeCompare(b.dueTime ?? "99") ||
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        +b.createdAt - +a.createdAt,
    );
  }

  const countList = await Promise.all(VIEWS.map((v) => db.task.count({ where: { userId, parentId: null, ...viewWhere(v, clock.today) } })));
  const counts = Object.fromEntries(VIEWS.map((v, i) => [v, countList[i]])) as Record<View, number>;
  return { today: clock.today, tasks: rows.map((r) => toTask(r, clock)), counts };
}

export async function getTaskRow(db: PrismaClient, userId: string, id: string) {
  const row = await db.task.findFirst({ where: { id, userId }, include: { subtasks: true } });
  if (!row) throw notFound("Task");
  return row;
}

export async function getTask(db: PrismaClient, userId: string, id: string) {
  return toTask(await getTaskRow(db, userId, id), await clockFor(db, userId));
}

function toData(input: TaskInput, clock: Clock): Prisma.TaskUncheckedUpdateInput {
  const { inMyDay, completed, startDate, dueDate, remindAt, recurrence, tags, parentId: _parentId, ...rest } = input;
  void _parentId;
  return {
    ...rest,
    ...(tags !== undefined ? { tags: [...new Set(tags.map((t) => t.trim().toLowerCase()))] } : {}),
    ...(startDate !== undefined ? { startDate: startDate ? dateToDb(startDate) : null } : {}),
    ...(dueDate !== undefined ? { dueDate: dueDate ? dateToDb(dueDate) : null, ...(dueDate === null ? { dueTime: null } : {}) } : {}),
    ...(remindAt !== undefined ? { remindAt: remindAt ? new Date(remindAt) : null } : {}),
    ...(recurrence !== undefined ? { recurrence: recurrence ?? Prisma.DbNull } : {}),
    ...(inMyDay !== undefined ? { myDayDate: inMyDay ? dateToDb(clock.today) : null } : {}),
    ...(completed !== undefined ? { completedAt: completed ? new Date() : null } : {}),
  };
}

function checkDates(row: { startDate: Date | null; dueDate: Date | null; recurrence: unknown }) {
  if (row.startDate && row.dueDate && row.startDate > row.dueDate) throw new HttpError(400, "invalid_dates", "The start date is after the due date");
  if (row.recurrence && !row.dueDate) throw new HttpError(400, "recurrence_needs_due_date", "Set a due date for a repeating task");
}

export async function createTask(db: PrismaClient, userId: string, input: TaskInput, id?: string) {
  if (!input.title) throw new HttpError(400, "validation_failed", "title: Required");
  const clock = await clockFor(db, userId);
  if (input.parentId) {
    const parent = await getTaskRow(db, userId, input.parentId);
    if (parent.parentId) throw new HttpError(400, "nested_subtask", "Subtasks cannot have subtasks");
  }
  const data = toData(input, clock) as Prisma.TaskUncheckedCreateInput;
  const position = input.parentId ? await db.task.count({ where: { parentId: input.parentId } }) : 0;
  checkDates({ startDate: (data.startDate as Date) ?? null, dueDate: (data.dueDate as Date) ?? null, recurrence: input.recurrence });
  const row = await db.task.create({ data: { ...data, ...(id ? { id } : {}), title: input.title, userId, parentId: input.parentId ?? null, position }, include: { subtasks: true } });
  if (row.remindAt) await syncReminders(db, "task", row.id);
  return toTask(row, clock);
}

/** Shifts a stored reminder by whole days, keeping its local time. */
function shiftInstant(instant: Date | null, days: number, timeZone: string) {
  if (!instant) return null;
  const local = utcToZoned(instant, timeZone);
  return zonedToUtc(addDays(local.date, days), local.time, timeZone);
}

/** For a repeating task being completed: creates the next one, due on the next occurrence. */
async function rollForward(db: PrismaClient, row: Row & { subtasks: Row[] }, timeZone: string) {
  const rule = row.recurrence as Recurrence | null;
  if (!rule || !row.dueDate) return;
  if (rule.count && rule.count <= 1) return;
  const due = dbToDate(row.dueDate);
  const next = nextOccurrenceAfter(due, { ...rule, count: null }, due);
  if (!next) return;
  const shift = daysBetween(due, next);
  const created = await db.task.create({
    data: {
      userId: row.userId,
      title: row.title,
      notes: row.notes,
      priority: row.priority,
      tags: row.tags,
      startDate: row.startDate ? dateToDb(addDays(dbToDate(row.startDate), shift)) : null,
      dueDate: dateToDb(next),
      dueTime: row.dueTime,
      remindAt: shiftInstant(row.remindAt, shift, timeZone),
      recurrence: { ...rule, count: rule.count ? rule.count - 1 : null },
      subtasks: {
        create: row.subtasks
          .filter((s) => !s.deletedAt)
          .map((s) => ({ userId: row.userId, title: s.title, notes: s.notes, priority: s.priority, position: s.position })),
      },
    },
  });
  if (created.remindAt) await syncReminders(db, "task", created.id);
}

export async function updateTask(db: PrismaClient, userId: string, id: string, input: TaskInput) {
  const current = await getTaskRow(db, userId, id);
  checkVersion(current);
  if (current.deletedAt) throw new HttpError(409, "deleted", "Restore the task before editing it");
  if (input.parentId !== undefined) throw new HttpError(400, "validation_failed", "parentId: Can only be set when creating");
  const clock = await clockFor(db, userId);
  const data = toData(input, clock);
  checkDates({
    startDate: data.startDate !== undefined ? (data.startDate as Date | null) : current.startDate,
    dueDate: data.dueDate !== undefined ? (data.dueDate as Date | null) : current.dueDate,
    recurrence: input.recurrence !== undefined ? input.recurrence : current.recurrence,
  });
  const completing = input.completed === true && !current.completedAt;
  // Completing a repeating task stops it repeating on this copy.
  const row = await db.task.update({
    where: { id },
    data: completing && current.recurrence ? { ...data, recurrence: Prisma.DbNull } : data,
    include: { subtasks: true },
  });
  if (completing) await rollForward(db, current, clock.timeZone);
  await syncReminders(db, "task", id);
  return toTask(row, clock);
}

/** Moves a task (and its subtasks) to Recently Deleted, or removes it for good. */
export async function deleteTask(db: PrismaClient, userId: string, id: string) {
  const current = await getTaskRow(db, userId, id);
  checkVersion(current);
  if (current.deletedAt) await db.task.delete({ where: { id } });
  else await db.task.update({ where: { id }, data: { deletedAt: new Date() } });
  await syncReminders(db, "task", id);
}

export async function restoreTask(db: PrismaClient, userId: string, id: string) {
  const current = await getTaskRow(db, userId, id);
  if (current.parentId) {
    const parent = await db.task.findUnique({ where: { id: current.parentId } });
    if (parent?.deletedAt) throw new HttpError(409, "parent_deleted", "Restore the parent task first");
  }
  await db.task.update({ where: { id }, data: { deletedAt: null } });
  await syncReminders(db, "task", id);
  return getTask(db, userId, id);
}

export async function duplicateTask(db: PrismaClient, userId: string, id: string) {
  const source = await getTaskRow(db, userId, id);
  const row = await db.task.create({
    data: {
      userId,
      parentId: source.parentId,
      title: `${source.title} (copy)`,
      notes: source.notes,
      priority: source.priority,
      tags: source.tags,
      startDate: source.startDate,
      dueDate: source.dueDate,
      dueTime: source.dueTime,
      recurrence: source.recurrence ?? undefined,
      position: source.position + 1,
      subtasks: {
        create: source.subtasks.filter((s) => !s.deletedAt).map((s) => ({ userId, title: s.title, notes: s.notes, priority: s.priority, position: s.position })),
      },
    },
    include: { subtasks: true },
  });
  return toTask(row, await clockFor(db, userId));
}

export async function bulkUpdate(db: PrismaClient, userId: string, request: BulkTaskRequest) {
  const owned = await db.task.findMany({ where: { id: { in: request.ids }, userId }, select: { id: true } });
  if (owned.length !== new Set(request.ids).size) throw notFound("Task");
  const ids = owned.map((t) => t.id);
  if (request.action === "complete" || request.action === "reopen") {
    for (const id of ids) await updateTask(db, userId, id, { completed: request.action === "complete" }).catch(() => undefined);
  } else if (request.action === "delete") {
    for (const id of ids) await deleteTask(db, userId, id);
  } else if (request.action === "restore") {
    for (const id of ids) await restoreTask(db, userId, id).catch(() => undefined);
  } else {
    const clock = await clockFor(db, userId);
    const data: Prisma.TaskUpdateManyMutationInput =
      request.action === "addToMyDay"
        ? { myDayDate: dateToDb(clock.today) }
        : request.action === "removeFromMyDay"
          ? { myDayDate: null }
          : request.action === "setPriority"
            ? { priority: request.priority ?? "none" }
            : { dueDate: request.dueDate ? dateToDb(request.dueDate) : null };
    if (request.action === "setPriority" && !request.priority) throw new HttpError(400, "validation_failed", "priority: Required");
    await db.task.updateMany({ where: { id: { in: ids }, userId }, data });
  }
  return { updated: ids.length };
}

