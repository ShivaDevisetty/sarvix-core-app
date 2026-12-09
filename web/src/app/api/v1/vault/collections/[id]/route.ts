import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { VaultCollectionInput } from "@/contract/vault";
import { deleteCollection, renameCollection } from "@/modules/vault/server/vault";

export const PATCH = authedRoute<{ id: string }>(async ({ request, user, db, params }) =>
  renameCollection(db, user.id, params.id, parseWith(VaultCollectionInput.pick({ nameBlob: true }), await readJson(request)).nameBlob),
);

export const DELETE = authedRoute<{ id: string }>(({ user, db, params }) => deleteCollection(db, user.id, params.id));
