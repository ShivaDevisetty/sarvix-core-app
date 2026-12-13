import { authedRoute } from "@/modules/auth/server/route";
import { revokeDevice } from "@/modules/vault/server/vault";

export const DELETE = authedRoute<{ id: string }>(({ user, db, params }) => revokeDevice(db, user.id, params.id));
