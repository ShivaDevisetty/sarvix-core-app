import { authedRoute } from "@/modules/auth/server/route";
import { takeSnapshot } from "@/modules/wealth/server/wealth";
import { json } from "@/server/api";

export const POST = authedRoute(async ({ user, db }) => {
  return json(await takeSnapshot(db, user.id, true), { status: 201 });
});
