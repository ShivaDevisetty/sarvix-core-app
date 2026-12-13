import { authedRoute } from "@/modules/auth/server/route";
import { listReports, saveReport } from "@/modules/cashflow/server/reports";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) =>
  listReports(db, user.id),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await saveReport(db, user.id, null, body), { status: 201 });
});
