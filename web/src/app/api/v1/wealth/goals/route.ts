import { authedRoute } from "@/modules/auth/server/route";
import { listGoals, saveGoal } from "@/modules/wealth/server/wealth";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => listGoals(db, user.id));
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await saveGoal(db, user.id, null, body), { status: 201 });
});
