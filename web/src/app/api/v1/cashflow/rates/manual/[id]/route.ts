import { authedRoute } from "@/modules/auth/server/route";
import { deleteManualRate } from "@/modules/cashflow/server/ledger";

export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteManualRate(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
