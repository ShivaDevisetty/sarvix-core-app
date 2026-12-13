import { authedRoute } from "@/modules/auth/server/route";
import { moveBudget } from "@/modules/cashflow/server/planning";
import { readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return moveBudget(db, user.id, params.id, body);
  },
);
