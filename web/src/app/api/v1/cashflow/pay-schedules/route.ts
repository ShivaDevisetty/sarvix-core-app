import { authedRoute } from "@/modules/auth/server/route";
import {
  listPaySchedules,
  savePaySchedule,
} from "@/modules/cashflow/server/planning";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) =>
  listPaySchedules(db, user.id),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await savePaySchedule(db, user.id, null, body), { status: 201 });
});
