import { authedRoute } from "@/modules/auth/server/route";
import { reconcileAccount } from "@/modules/cashflow/server/reports";
import { readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return reconcileAccount(db, user.id, params.id, body);
  },
);
