import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { ChapterInput, type Goal, GoalInput, JourneyPrefs, LANDMARKS, type Milestone, MilestoneInput, ReviewInput, SkillInput } from "@/contract/journey";
import { syncManagedEvent } from "@/modules/calendar/server/events";
import { createTask } from "@/modules/todo/server/tasks";
import { HttpError, notFound } from "@/server/api";
import { type Collection, createRecord, d, listRecords, ownRow, readPrefs, toRecord, updateRecord, userToday, writePrefs } from "@/server/records";
import { goalProgress, landmarkOf, milestoneKindForGoal } from "../logic";

type Db = PrismaClient;

/** My Journey. Personal only; links to other modules are references, never copies. */

async function syncMilestoneEvents(db: Db, userId: string, m: Milestone) {
  await syncManagedEvent(db, userId, { type: "milestone", id: m.id }, m.remind && m.startDate && m.status === "future" ? { title: m.title, date: m.startDate, reminderDays: [...m.reminderDays, 0], color: "purple" } : null);
  await syncManagedEvent(db, userId, { type: "certification", id: m.id }, m.remind && m.expiryDate ? { title: `Certification expires: ${m.title}`, date: m.expiryDate, reminderDays: [...m.reminderDays, 0], color: "orange" } : null);
}

export const JOURNEY = {
  milestones: {
    model: "milestone",
    path: "milestones",
    name: "Milestone",
    input: MilestoneInput,
    columns: (i) => ({ kind: i.kind, status: i.status, title: i.title, startDate: d(i.startDate) }),
    dateColumn: "startDate",
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    limit: 5000,
    check: async (db, userId, i) => {
      if (i.startDate && i.endDate && i.endDate < i.startDate) throw new HttpError(400, "invalid_range", "The end date is before the start date");
      if (i.chapterId && !(await db.lifeChapter.findFirst({ where: { id: i.chapterId, userId } }))) throw notFound("Chapter");
    },
    afterWrite: (db, userId, m) => syncMilestoneEvents(db, userId, m as unknown as Milestone),
    afterDelete: async (db, userId, id) => {
      await syncManagedEvent(db, userId, { type: "milestone", id }, null);
      await syncManagedEvent(db, userId, { type: "certification", id }, null);
      await db.trip.updateMany({ where: { userId, milestoneId: id }, data: { milestoneId: null } });
      await db.goal.updateMany({ where: { userId, milestoneId: id }, data: { milestoneId: null } });
    },
  } satisfies Collection<typeof MilestoneInput>,
  goals: {
    model: "goal",
    path: "goals",
    name: "Goal",
    input: GoalInput,
    columns: (i) => ({ title: i.title, status: i.status, targetDate: d(i.targetDate) }),
    orderBy: [{ targetDate: "asc" }, { createdAt: "desc" }],
    limit: 2000,
    extra: (row) => ({ completedAt: (row.completedAt as Date | null)?.toISOString() ?? null, milestoneId: (row.milestoneId as string | null) ?? null, reschedules: row.reschedules ?? [] }),
  } satisfies Collection<typeof GoalInput>,
  chapters: {
    model: "lifeChapter",
    path: "chapters",
    name: "Chapter",
    input: ChapterInput,
    columns: (i) => ({ startDate: d(i.startDate) }),
    dateColumn: "startDate",
    orderBy: [{ startDate: "asc" }],
    limit: 200,
    check: async (_db, _u, i) => {
      if (i.endDate && i.endDate < i.startDate) throw new HttpError(400, "invalid_range", "The chapter ends before it starts");
    },
    afterDelete: async (db, userId, id) => {
      for (const row of await db.milestone.findMany({ where: { userId } }))
        if ((row.data as Milestone).chapterId === id) await db.milestone.update({ where: { id: row.id }, data: { data: { ...(row.data as object), chapterId: null } } });
    },
  } satisfies Collection<typeof ChapterInput>,
  skills: { model: "skill", path: "skills", name: "Skill", input: SkillInput, columns: (i) => ({ name: i.name }), orderBy: [{ name: "asc" }], limit: 1000 } satisfies Collection<typeof SkillInput>,
  reviews: {
    model: "annualReview",
    path: "reviews",
    name: "Annual review",
    input: ReviewInput,
    columns: (i) => ({ year: i.year }),
    orderBy: [{ year: "desc" }],
    limit: 300,
    check: async (db, userId, i, id) => {
      const other = await db.annualReview.findFirst({ where: { userId, year: i.year } });
      if (other && other.id !== id) throw new HttpError(409, "already_exists", `There is already a review for ${i.year}`);
    },
  } satisfies Collection<typeof ReviewInput>,
} as const;

/**
 * Goal updates: a changed target date is kept as a reschedule, and finishing a
 * goal records when it happened and adds it to the timeline (dream to reality).
 */
export async function updateGoal(db: Db, userId: string, id: string, body: unknown) {
  const before = toRecord(JOURNEY.goals, await ownRow(db, JOURNEY.goals as unknown as Collection, userId, id)) as unknown as Goal;
  const patch = (body ?? {}) as Partial<Goal>;
  const extra: Record<string, unknown> = {};
  if (patch.targetDate !== undefined && (patch.targetDate ?? null) !== (before.targetDate ?? null))
    extra.reschedules = [...before.reschedules, { from: before.targetDate ?? null, to: patch.targetDate ?? null, at: new Date().toISOString() }].slice(-50);
  if (patch.status === "done" && before.status !== "done") {
    extra.completedAt = new Date();
    if (!before.milestoneId) {
      const m = await createRecord(db, JOURNEY.milestones, userId, {
        kind: milestoneKindForGoal(patch.category ?? before.category),
        title: patch.title ?? before.title,
        startDate: await userToday(db, userId),
        status: "past",
        description: patch.description ?? before.description,
        tags: patch.tags ?? before.tags,
        source: { type: "goal", id },
      });
      extra.milestoneId = m.id;
    }
  } else if (patch.status && patch.status !== "done" && before.status === "done") extra.completedAt = null;
  return updateRecord(db, JOURNEY.goals, userId, id, body, extra);
}

/** Turns one goal step into a To-Do task and keeps the link on the step. */
export async function stepToTask(db: Db, userId: string, goalId: string, stepId: string) {
  const goal = toRecord(JOURNEY.goals, await ownRow(db, JOURNEY.goals as unknown as Collection, userId, goalId)) as unknown as Goal;
  const step = goal.steps.find((s) => s.id === stepId);
  if (!step) throw notFound("Step");
  if (step.taskId && (await db.task.findFirst({ where: { id: step.taskId, userId, deletedAt: null } }))) throw new HttpError(409, "already_a_task", "This step is already a task");
  const task = await createTask(db, userId, { title: step.text, notes: `From the goal "${goal.title}" in My Journey.`, dueDate: step.dueDate ?? null, tags: ["journey"] });
  const updated = await updateRecord(db, JOURNEY.goals, userId, goalId, { steps: goal.steps.map((s) => (s.id === stepId ? { ...s, taskId: task.id } : s)) });
  return { goal: updated, taskId: task.id };
}

export const getPrefs = (db: Db, userId: string) => readPrefs(db, userId, "journey", JourneyPrefs, { appearance: "auto" });
export const updatePrefs = (db: Db, userId: string, patch: unknown) => writePrefs(db, userId, "journey", JourneyPrefs, { appearance: "auto" }, patch);

export async function journeyOverview(db: Db, userId: string) {
  const milestones = (await listRecords(db, JOURNEY.milestones, userId)) as unknown as Milestone[];
  const goals = (await listRecords(db, JOURNEY.goals, userId)) as unknown as Goal[];
  const chapters = await listRecords(db, JOURNEY.chapters, userId);
  const landmarks = Object.fromEntries(LANDMARKS.map((l) => [l, 0])) as Record<(typeof LANDMARKS)[number], number>;
  for (const m of milestones) landmarks[landmarkOf(m)]++;
  landmarks.observatory += goals.filter((g) => g.status !== "done" && g.status !== "dropped").length;
  return {
    milestones,
    goals: goals.map((g) => ({ ...g, computedProgress: goalProgress(g) })),
    chapters,
    counts: {
      past: milestones.filter((m) => m.status === "past").length,
      present: milestones.filter((m) => m.status === "present").length,
      future: milestones.filter((m) => m.status === "future").length,
      goals: goals.length,
      done: goals.filter((g) => g.status === "done").length,
    },
    landmarks,
    prefs: await getPrefs(db, userId),
  };
}

export async function exportJourney(db: Db, userId: string) {
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString() };
  for (const [key, c] of Object.entries(JOURNEY)) out[key] = await listRecords(db, c as unknown as Collection, userId, { limit: 5000 });
  return out;
}

export async function deleteJourneyData(db: Db, userId: string) {
  for (const m of await db.milestone.findMany({ where: { userId }, select: { id: true } })) {
    await syncManagedEvent(db, userId, { type: "milestone", id: m.id }, null);
    await syncManagedEvent(db, userId, { type: "certification", id: m.id }, null);
  }
  await db.trip.updateMany({ where: { userId }, data: { milestoneId: null } });
  for (const model of ["milestone", "goal", "lifeChapter", "skill", "annualReview"] as const) await (db[model] as unknown as { deleteMany(a: unknown): Promise<unknown> }).deleteMany({ where: { userId } });
}
