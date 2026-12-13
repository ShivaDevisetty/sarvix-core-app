import { authedRoute } from "@/modules/auth/server/route";
import { createImport, listImports } from "@/modules/cashflow/server/reports";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) =>
  listImports(db, user.id),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await createImport(db, user.id, body), { status: 201 });
});
