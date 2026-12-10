import { authedRoute } from "@/modules/auth/server/route";
import { JOURNEY, updateGoal } from "@/modules/journey/server/journey";
import { readJson } from "@/server/api";
import { deleteRecord, getRecord } from "@/server/records";

export const GET = authedRoute<{ id: string }>(async ({ params, user, db }) => getRecord(db, JOURNEY.goals, user.id, params.id));
export const PATCH = authedRoute<{ id: string }>(async ({ request, params, user, db }) => updateGoal(db, user.id, params.id, await readJson(request)));
export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await deleteRecord(db, JOURNEY.goals as never, user.id, params.id);
  return new Response(null, { status: 204 });
});
