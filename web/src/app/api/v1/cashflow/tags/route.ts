import { authedRoute } from "@/modules/auth/server/route";
import { createTag, listTags } from "@/modules/cashflow/server/ledger";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => listTags(db, user.id));
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await createTag(db, user.id, body), { status: 201 });
});
