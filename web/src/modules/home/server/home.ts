import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { HomeResponse } from "@/contract/home";
import { addDays } from "@/lib/time";
import { listOccurrences } from "@/modules/calendar/server/events";
import { overview as cashflowOverview } from "@/modules/cashflow/server/reports";
import { overview as fitnessOverview } from "@/modules/fitness/server/fitness";
import { toNote } from "@/modules/notes/server/notes";
import { listNotifications } from "@/modules/notifications/server/notifications";
import { listTasks } from "@/modules/todo/server/tasks";

/** Home dashboard v1: today's events and tasks, pinned notes and unread alerts. */
export async function getHome(db: PrismaClient, userId: string): Promise<HomeResponse> {
  const [myDay, today, pinned, notifications] = await Promise.all([
    listTasks(db, userId, { view: "myday" }),
    listTasks(db, userId, { view: "today" }),
    db.note.findMany({ where: { userId, pinned: true, deletedAt: null, archivedAt: null }, orderBy: { updatedAt: "desc" }, take: 6 }),
    listNotifications(db, userId, { unreadOnly: true, limit: 3 }),
  ]);
  const [events, fit] = await Promise.all([listOccurrences(db, userId, { from: today.today, to: addDays(today.today, 1) }), fitnessOverview(db, userId, today.today)]);
  const w = fit.todayWorkout;
  const money = (await db.finAccount.count({ where: { userId } })) > 0 ? await cashflowOverview(db, userId) : null;
  return {
    today: today.today,
    events: events.occurrences,
    myDay: myDay.tasks,
    dueToday: today.tasks.filter((t) => t.dueDate === today.today),
    overdueCount: today.counts.overdue,
    pinnedNotes: pinned.map(toNote),
    notifications: notifications.notifications,
    unreadCount: notifications.unreadCount,
    fitness: {
      steps: fit.today.steps,
      stepGoal: fit.profile.stepGoal,
      kcal: fit.today.intake.kcal,
      kcalTarget: fit.today.targets.kcal,
      workout: w ? { id: w.id, name: w.name, status: w.status } : null,
    },
    cashflow: money && {
      currency: money.currency,
      spentMinor: money.month.expense,
      safeMinor: money.safeToSpend.safeMinor,
      billsDue: money.billsDue.length,
      overdueBills: money.billsDue.filter((b) => b.overdue).length,
      privacyMode: money.privacyMode,
    },
  };
}
