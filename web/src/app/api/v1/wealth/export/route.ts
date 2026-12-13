import { authedRoute } from "@/modules/auth/server/route";
import { exportWealth } from "@/modules/wealth/server/wealth";

export const GET = authedRoute(async ({ user, db }) =>
  exportWealth(db, user.id),
);
