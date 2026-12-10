import { authedRoute } from "@/modules/auth/server/route";
import { json, parseWith, readJson } from "@/server/api";
import { CreateIdDocument } from "@/contract/vault";
import { createDoc, listDocs } from "@/modules/ids/server/ids";

export const GET = authedRoute(({ user, db }) => listDocs(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) =>
  json(await createDoc(db, user.id, parseWith(CreateIdDocument, await readJson(request))), { status: 201 }),
);
