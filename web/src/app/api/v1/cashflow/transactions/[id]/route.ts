import { authedRoute } from "@/modules/auth/server/route";
import { deleteTxn, getTxn, updateTxn } from "@/modules/cashflow/server/ledger";
import { readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  getTxn(db, user.id, params.id),
);
export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return updateTxn(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteTxn(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
