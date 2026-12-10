import { authedRoute } from "@/modules/auth/server/route";
import { overview } from "@/modules/cashflow/server/reports";

export const GET = authedRoute(async ({ user, db }) => overview(db, user.id));
