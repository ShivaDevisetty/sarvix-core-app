import { authedRoute } from "@/modules/auth/server/route";
import { deleteGoal, saveGoal } from "@/modules/wealth/server/wealth";
import { readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return saveGoal(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteGoal(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
