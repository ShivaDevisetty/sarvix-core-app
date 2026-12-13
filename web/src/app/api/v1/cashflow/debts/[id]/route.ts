import { authedRoute } from "@/modules/auth/server/route";
import {
  deleteDebt,
  getDebt,
  saveDebt,
} from "@/modules/cashflow/server/planning";
import { readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  getDebt(db, user.id, params.id),
);
export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return saveDebt(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteDebt(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
