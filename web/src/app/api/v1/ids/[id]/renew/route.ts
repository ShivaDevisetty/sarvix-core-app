import { authedRoute } from "@/modules/auth/server/route";
import { json, parseWith, readJson } from "@/server/api";
import { RenewIdDocument } from "@/contract/vault";
import { renewDoc } from "@/modules/ids/server/ids";

export const POST = authedRoute<{ id: string }>(async ({ request, user, db, params }) =>
  json(await renewDoc(db, user.id, params.id, parseWith(RenewIdDocument, await readJson(request))), { status: 201 }),
);
