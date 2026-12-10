import { authedRoute } from "@/modules/auth/server/route";
import { listDebts, saveDebt } from "@/modules/cashflow/server/planning";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => listDebts(db, user.id));
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await saveDebt(db, user.id, null, body), { status: 201 });
});
