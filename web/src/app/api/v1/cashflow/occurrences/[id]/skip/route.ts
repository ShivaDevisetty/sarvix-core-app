import { authedRoute } from "@/modules/auth/server/route";
import { skipOccurrence } from "@/modules/cashflow/server/planning";

export const POST = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  skipOccurrence(db, user.id, params.id),
);
