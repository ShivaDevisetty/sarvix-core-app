import { authedRoute } from "@/modules/auth/server/route";
import { listAssets, saveAsset } from "@/modules/wealth/server/wealth";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => listAssets(db, user.id));
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await saveAsset(db, user.id, null, body), { status: 201 });
});
