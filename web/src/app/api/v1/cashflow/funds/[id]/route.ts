import { authedRoute } from "@/modules/auth/server/route";
import { deleteFund, saveFund } from "@/modules/cashflow/server/planning";
import { readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return saveFund(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteFund(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
