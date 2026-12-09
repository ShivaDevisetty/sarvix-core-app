import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AppNotification } from "@/contract/notifications";
import { notFound } from "@/server/api";
import { type SourceType, snoozeReminder } from "./reminders";

type Row = NonNullable<Awaited<ReturnType<PrismaClient["notification"]["findUnique"]>>>;

export function toNotification(row: Row): AppNotification {
  return {
    id: row.id,
    kind: row.kind as AppNotification["kind"],
    title: row.title,
    body: row.body,
    link: row.link,
    sourceType: row.sourceType as AppNotification["sourceType"],
    sourceId: row.sourceId,
    canSnooze: row.kind === "reminder" && row.sourceType !== null,
    read: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listNotifications(db: PrismaClient, userId: string, options: { unreadOnly?: boolean; limit?: number } = {}) {
  const [rows, unreadCount] = await Promise.all([
    db.notification.findMany({
      where: { userId, ...(options.unreadOnly ? { readAt: null } : {}) },
      orderBy: { createdAt: "desc" },
      take: Math.min(options.limit ?? 50, 100),
    }),
    db.notification.count({ where: { userId, readAt: null } }),
  ]);
  return { notifications: rows.map(toNotification), unreadCount };
}

async function own(db: PrismaClient, userId: string, id: string) {
  const row = await db.notification.findFirst({ where: { id, userId } });
  if (!row) throw notFound("Notification");
  return row;
}

export async function setRead(db: PrismaClient, userId: string, id: string, read: boolean) {
  await own(db, userId, id);
  return toNotification(await db.notification.update({ where: { id }, data: { readAt: read ? new Date() : null } }));
}

export async function markAllRead(db: PrismaClient, userId: string) {
  const { count } = await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
  return { updated: count };
}

export async function deleteNotification(db: PrismaClient, userId: string, id: string) {
  await own(db, userId, id);
  await db.notification.delete({ where: { id } });
}

/** Snoozes the reminder behind a notification and marks it read. */
export async function snoozeNotification(db: PrismaClient, userId: string, id: string, minutes: number) {
  const row = await own(db, userId, id);
  if (row.kind !== "reminder" || !row.sourceType || !row.sourceId) throw notFound("Reminder");
  const until = await snoozeReminder(db, userId, row.sourceType as SourceType, row.sourceId, minutes);
  await db.notification.update({ where: { id }, data: { readAt: new Date() } });
  return { snoozedUntil: until.toISOString() };
}

export async function savePushSubscription(db: PrismaClient, userId: string, input: { kind: "web" | "fcm"; endpoint: string }, userAgent: string | null) {
  // A device token belongs to whoever signed in on it last.
  await db.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    create: { userId, kind: input.kind, endpoint: input.endpoint, userAgent },
    update: { userId, kind: input.kind, userAgent, failureCount: 0 },
  });
}

export async function removePushSubscription(db: PrismaClient, userId: string, endpoint: string) {
  await db.pushSubscription.deleteMany({ where: { userId, endpoint } });
}
