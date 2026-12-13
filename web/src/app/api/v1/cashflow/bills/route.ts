import { authedRoute } from "@/modules/auth/server/route";
import { createBill, listBills } from "@/modules/cashflow/server/planning";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => listBills(db, user.id));
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await createBill(db, user.id, body), { status: 201 });
});
