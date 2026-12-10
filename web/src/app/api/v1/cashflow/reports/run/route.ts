import { authedRoute } from "@/modules/auth/server/route";
import { runReport } from "@/modules/cashflow/server/reports";
import { readJson } from "@/server/api";

export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return runReport(db, user.id, body);
});
