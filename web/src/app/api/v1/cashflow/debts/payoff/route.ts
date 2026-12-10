import { authedRoute } from "@/modules/auth/server/route";
import { planPayoff } from "@/modules/cashflow/server/planning";
import { readJson } from "@/server/api";

export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return planPayoff(db, user.id, body);
});
