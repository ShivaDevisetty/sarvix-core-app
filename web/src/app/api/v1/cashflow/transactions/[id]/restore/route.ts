import { authedRoute } from "@/modules/auth/server/route";
import { restoreTxn } from "@/modules/cashflow/server/ledger";

export const POST = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  restoreTxn(db, user.id, params.id),
);
