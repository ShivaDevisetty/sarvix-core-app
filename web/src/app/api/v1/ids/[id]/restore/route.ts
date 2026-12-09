import { authedRoute } from "@/modules/auth/server/route";
import { restoreDoc } from "@/modules/ids/server/ids";

export const POST = authedRoute<{ id: string }>(({ user, db, params }) => restoreDoc(db, user.id, params.id));
