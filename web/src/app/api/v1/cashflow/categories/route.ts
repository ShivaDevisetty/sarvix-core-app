import { authedRoute } from "@/modules/auth/server/route";
import {
  createCategory,
  listCategories,
} from "@/modules/cashflow/server/ledger";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) =>
  listCategories(db, user.id),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await createCategory(db, user.id, body), { status: 201 });
});
