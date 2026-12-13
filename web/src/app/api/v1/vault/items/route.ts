import { authedRoute } from "@/modules/auth/server/route";
import { json, parseWith, readJson } from "@/server/api";
import { CreateVaultItem } from "@/contract/vault";
import { createItems, listItems } from "@/modules/vault/server/vault";

export const GET = authedRoute(({ user, db }) => listItems(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) => {
  const { authView, ...item } = parseWith(CreateVaultItem, await readJson(request));
  const [created] = await createItems(db, user.id, authView, [item]);
  return json(created, { status: 201 });
});
