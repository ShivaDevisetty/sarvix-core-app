import { authedRoute } from "@/modules/auth/server/route";
import { rescheduleOccurrence } from "@/modules/cashflow/server/planning";
import { readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return rescheduleOccurrence(db, user.id, params.id, body);
  },
);
