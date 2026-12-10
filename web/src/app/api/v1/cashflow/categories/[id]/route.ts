import { authedRoute } from "@/modules/auth/server/route";
import {
  deleteCategory,
  updateCategory,
} from "@/modules/cashflow/server/ledger";
import { readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return updateCategory(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteCategory(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
