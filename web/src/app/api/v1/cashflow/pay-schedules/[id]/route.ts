import { authedRoute } from "@/modules/auth/server/route";
import {
  deletePaySchedule,
  savePaySchedule,
} from "@/modules/cashflow/server/planning";
import { readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return savePaySchedule(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deletePaySchedule(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
