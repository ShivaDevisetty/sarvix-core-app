import { authedRoute } from "@/modules/auth/server/route";
import {
  budgetStatus,
  deleteBudget,
  updateBudget,
} from "@/modules/cashflow/server/planning";
import { readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(
  async ({ user, db, params, url }) =>
    budgetStatus(
      db,
      user.id,
      params.id,
      url.searchParams.get("date") ?? undefined,
    ),
);
export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return updateBudget(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteBudget(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
