import { authedRoute } from "@/modules/auth/server/route";
import { goalMilestone } from "@/modules/wealth/server/wealth";

export const POST = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  goalMilestone(db, user.id, params.id),
);
