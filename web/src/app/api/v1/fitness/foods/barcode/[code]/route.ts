import { authedRoute } from "@/modules/auth/server/route";
import { foodByBarcode } from "@/modules/fitness/server/fitness";

export const GET = authedRoute<{ code: string }>(async ({ params, user, db }) => foodByBarcode(db, user.id, params.code));
