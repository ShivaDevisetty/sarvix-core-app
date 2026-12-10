import { authedRoute } from "@/modules/auth/server/route";
import { forecast } from "@/modules/cashflow/server/planning";

export const GET = authedRoute(async ({ user, db }) => forecast(db, user.id));
