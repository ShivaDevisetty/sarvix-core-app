import { authedRoute } from "@/modules/auth/server/route";
import { wealthOverview } from "@/modules/wealth/server/wealth";

export const GET = authedRoute(async ({ user, db }) =>
  wealthOverview(db, user.id),
);
