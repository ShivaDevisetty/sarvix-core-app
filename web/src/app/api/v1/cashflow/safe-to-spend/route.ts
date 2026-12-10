import { authedRoute } from "@/modules/auth/server/route";
import { safeOut } from "@/modules/cashflow/server/planning";

export const GET = authedRoute(async ({ user, db }) => safeOut(db, user.id));
