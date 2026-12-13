import { authedRoute } from "@/modules/auth/server/route";
import { json, parseWith, readJson } from "@/server/api";
import { BulkCreateVaultItems } from "@/contract/vault";
import { createItems } from "@/modules/vault/server/vault";

/** Imports and backup restores: items already encrypted on the device. */
export const POST = authedRoute(async ({ request, user, db }) => {
  const input = parseWith(BulkCreateVaultItems, await readJson(request));
  return json({ items: await createItems(db, user.id, input.authView, input.items, "import") }, { status: 201 });
});
