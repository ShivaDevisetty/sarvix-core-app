import { authedRoute } from "@/modules/auth/server/route";
import { z } from "@/contract/zod";
import { deleteNotification, setRead } from "@/modules/notifications/server/notifications";
import { parseWith, readJson } from "@/server/api";

const Body = z.object({ read: z.boolean() }).strict();

export const PATCH = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  setRead(db, user.id, params.id, parseWith(Body, await readJson(request)).read),
);

export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await deleteNotification(db, user.id, params.id);
  return new Response(null, { status: 204 });
});
