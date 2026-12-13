import { z } from "./zod";

export const AppNotification = z
  .object({
    id: z.string(),
    kind: z.enum(["reminder", "system"]),
    title: z.string(),
    body: z.string(),
    link: z.string().nullable(),
    sourceType: z.enum(["note", "task", "event"]).nullable(),
    sourceId: z.string().nullable(),
    canSnooze: z.boolean(),
    read: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .openapi("Notification");

export type AppNotification = z.infer<typeof AppNotification>;

export const NotificationList = z
  .object({ notifications: z.array(AppNotification), unreadCount: z.int() })
  .openapi("NotificationList");

export const SnoozeRequest = z.object({ minutes: z.int().min(5).max(10_080) }).strict().openapi("SnoozeRequest");

export const PushSubscriptionInput = z
  .object({
    kind: z.enum(["web", "fcm"]),
    endpoint: z.string().min(10).max(2000).describe("Web push endpoint URL, or FCM registration token"),
  })
  .strict()
  .openapi("PushSubscriptionInput");

export const PushConfig = z
  .object({
    webPushPublicKey: z.string().nullable().describe("VAPID public key; null when web push is not configured"),
    fcmEnabled: z.boolean(),
  })
  .openapi("PushConfig");
