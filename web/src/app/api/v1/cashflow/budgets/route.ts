import { authedRoute } from "@/modules/auth/server/route";
import { createBudget, listBudgets } from "@/modules/cashflow/server/planning";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db, url }) =>
  listBudgets(db, user.id, url.searchParams.get("date") ?? undefined),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await createBudget(db, user.id, body), { status: 201 });
});
