import { authedRoute } from "@/modules/auth/server/route";
import { receiveTxn } from "@/modules/cashflow/server/ledger";
import { readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return receiveTxn(db, user.id, params.id, body);
  },
);
