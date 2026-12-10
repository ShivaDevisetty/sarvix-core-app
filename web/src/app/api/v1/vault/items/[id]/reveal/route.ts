import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { ViewAuth } from "@/contract/vault";
import { revealItem } from "@/modules/vault/server/vault";

export const POST = authedRoute<{ id: string }>(async ({ request, user, db, params }) =>
  revealItem(db, user.id, params.id, parseWith(ViewAuth, await readJson(request)).authView),
);
