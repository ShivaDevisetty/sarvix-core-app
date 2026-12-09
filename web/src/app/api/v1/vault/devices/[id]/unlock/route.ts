import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { DeviceUnlockRequest } from "@/contract/vault";
import { unlockWithDevice } from "@/modules/vault/server/vault";

export const POST = authedRoute<{ id: string }>(async ({ request, user, db, params }) =>
  unlockWithDevice(db, user.id, params.id, parseWith(DeviceUnlockRequest, await readJson(request)).auth),
);
