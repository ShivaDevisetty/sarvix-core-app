import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { ViewAuth } from "@/contract/vault";
import { revealDoc } from "@/modules/ids/server/ids";

export const POST = authedRoute<{ id: string }>(async ({ request, user, db, params }) =>
  revealDoc(db, user.id, params.id, parseWith(ViewAuth, await readJson(request)).authView),
);
