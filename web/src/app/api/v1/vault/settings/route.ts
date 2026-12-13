import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { VaultSettings } from "@/contract/vault";
import { updateSettings } from "@/modules/vault/server/vault";

export const PATCH = authedRoute(async ({ request, user, db }) =>
  updateSettings(db, user.id, parseWith(VaultSettings.partial().strict(), await readJson(request))),
);
