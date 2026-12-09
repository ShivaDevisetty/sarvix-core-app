import { authedRoute } from "@/modules/auth/server/route";
import { json, parseWith, readJson } from "@/server/api";
import { ResetVaultRequest, VaultSetupRequest } from "@/contract/vault";
import { createVault, getStatus, resetVault } from "@/modules/vault/server/vault";

export const GET = authedRoute(({ user, db }) => getStatus(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) =>
  json(await createVault(db, user.id, parseWith(VaultSetupRequest, await readJson(request))), { status: 201 }),
);

export const DELETE = authedRoute(async ({ request, user, db }) => {
  parseWith(ResetVaultRequest, await readJson(request));
  await resetVault(db, user.id);
});
