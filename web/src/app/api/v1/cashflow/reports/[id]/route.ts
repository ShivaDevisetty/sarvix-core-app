import { authedRoute } from "@/modules/auth/server/route";
import { deleteReport, saveReport } from "@/modules/cashflow/server/reports";
import { readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return saveReport(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteReport(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
