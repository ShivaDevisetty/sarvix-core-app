import { authedRoute } from "@/modules/auth/server/route";
import { setFavorite } from "@/modules/fitness/server/fitness";

export const PUT = authedRoute<{ id: string }>(async ({ params, user, db }) => setFavorite(db, user.id, params.id, true));
export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => setFavorite(db, user.id, params.id, false));
