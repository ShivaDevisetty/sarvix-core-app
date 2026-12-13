import { authedRoute } from "@/modules/auth/server/route";
import { restoreItem } from "@/modules/vault/server/vault";

export const POST = authedRoute<{ id: string }>(({ user, db, params }) => restoreItem(db, user.id, params.id));
