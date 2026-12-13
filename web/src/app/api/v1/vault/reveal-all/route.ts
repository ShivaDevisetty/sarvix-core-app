import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { RevealAllRequest } from "@/contract/vault";
import { revealAll } from "@/modules/vault/server/vault";
import { revealAllDocs } from "@/modules/ids/server/ids";

/** Every secret blob at once, for the security check, backups and exports. Logged. */
export const POST = authedRoute(async ({ request, user, db }) => {
  const input = parseWith(RevealAllRequest, await readJson(request));
  const [items, ids] = await Promise.all([
    revealAll(db, user.id, input.authView, input.purpose),
    input.includeIds ? revealAllDocs(db, user.id, input.authView, input.purpose) : null,
  ]);
  return { secretKeyByView: items.secretKeyByView, items: items.items, documents: ids?.items ?? [] };
});
