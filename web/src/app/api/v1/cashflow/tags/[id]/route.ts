import { authedRoute } from "@/modules/auth/server/route";
import { deleteTag } from "@/modules/cashflow/server/ledger";

export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteTag(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
