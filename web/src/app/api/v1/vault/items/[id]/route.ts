import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { UpdateVaultItem } from "@/contract/vault";
import { deleteItem, updateItem } from "@/modules/vault/server/vault";

export const PATCH = authedRoute<{ id: string }>(async ({ request, user, db, params }) =>
  updateItem(db, user.id, params.id, parseWith(UpdateVaultItem, await readJson(request))),
);

export const DELETE = authedRoute<{ id: string }>(({ url, user, db, params }) => deleteItem(db, user.id, params.id, url.searchParams.get("force") === "1"));
