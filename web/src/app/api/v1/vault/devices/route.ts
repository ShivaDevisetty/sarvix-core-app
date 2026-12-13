import { authedRoute } from "@/modules/auth/server/route";
import { json, parseWith, readJson } from "@/server/api";
import { RegisterVaultDevice } from "@/contract/vault";
import { listDevices, registerDevice, revokeAllDevices } from "@/modules/vault/server/vault";

export const GET = authedRoute(({ user, db }) => listDevices(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) =>
  json(await registerDevice(db, user.id, parseWith(RegisterVaultDevice, await readJson(request))), { status: 201 }),
);

export const DELETE = authedRoute(({ user, db }) => revokeAllDevices(db, user.id));
