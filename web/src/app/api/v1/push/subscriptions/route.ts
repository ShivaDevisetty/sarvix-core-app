import { authedRoute } from "@/modules/auth/server/route";
import { PushSubscriptionInput } from "@/contract/notifications";
import { z } from "@/contract/zod";
import { removePushSubscription, savePushSubscription } from "@/modules/notifications/server/notifications";
import { HttpError, parseWith, readJson } from "@/server/api";

export const POST = authedRoute(async ({ request, user, db }) => {
  const input = parseWith(PushSubscriptionInput, await readJson(request));
  if (input.kind === "web" && !/^https:\/\/[^/]+\//.test(input.endpoint)) {
    throw new HttpError(400, "validation_failed", "endpoint: Web push endpoints must be https URLs");
  }
  await savePushSubscription(db, user.id, input, request.headers.get("user-agent"));
  return new Response(null, { status: 204 });
});

export const DELETE = authedRoute(async ({ request, user, db }) => {
  const { endpoint } = parseWith(z.object({ endpoint: z.string().min(1) }), await readJson(request));
  await removePushSubscription(db, user.id, endpoint);
  return new Response(null, { status: 204 });
});
