import { authedRoute } from "@/modules/auth/server/route";
import { listNotifications } from "@/modules/notifications/server/notifications";

export const GET = authedRoute(async ({ url, user, db }) =>
  listNotifications(db, user.id, {
    unreadOnly: url.searchParams.get("unread") === "true",
    limit: Number(url.searchParams.get("limit")) || undefined,
  }),
);
