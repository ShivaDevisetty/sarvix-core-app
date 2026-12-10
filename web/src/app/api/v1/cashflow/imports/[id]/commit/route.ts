import { authedRoute } from "@/modules/auth/server/route";
import { commitImport } from "@/modules/cashflow/server/reports";

export const POST = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  commitImport(db, user.id, params.id),
);
