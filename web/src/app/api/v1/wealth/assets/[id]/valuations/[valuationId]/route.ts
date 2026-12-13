import { authedRoute } from "@/modules/auth/server/route";
import { deleteValuation } from "@/modules/wealth/server/wealth";

export const DELETE = authedRoute<{ id: string; valuationId: string }>(
  async ({ user, db, params }) =>
    deleteValuation(db, user.id, params.id, params.valuationId),
);
