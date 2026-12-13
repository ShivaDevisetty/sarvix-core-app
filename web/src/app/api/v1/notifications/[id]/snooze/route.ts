import { authedRoute } from "@/modules/auth/server/route";
import { SnoozeRequest } from "@/contract/notifications";
import { snoozeNotification } from "@/modules/notifications/server/notifications";
import { parseWith, readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  snoozeNotification(db, user.id, params.id, parseWith(SnoozeRequest, await readJson(request)).minutes),
);
