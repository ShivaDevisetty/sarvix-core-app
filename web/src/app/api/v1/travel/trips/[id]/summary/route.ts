import { authedRoute } from "@/modules/auth/server/route";
import { tripSummary } from "@/modules/travel/server/travel";

export const GET = authedRoute<{ id: string }>(async ({ params, user, db }) => tripSummary(db, user.id, params.id));
