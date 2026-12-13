import { authedRoute } from "@/modules/auth/server/route";
import { json, parseWith, readJson } from "@/server/api";
import { VaultCollectionInput } from "@/contract/vault";
import { createCollection, listCollections } from "@/modules/vault/server/vault";

export const GET = authedRoute(({ user, db }) => listCollections(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) =>
  json(await createCollection(db, user.id, parseWith(VaultCollectionInput, await readJson(request))), { status: 201 }),
);
