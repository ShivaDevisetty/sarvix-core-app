import { authedRoute } from "@/modules/auth/server/route";
import { payOccurrence } from "@/modules/cashflow/server/planning";
import { json, readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return json(await payOccurrence(db, user.id, params.id, body), {
      status: 201,
    });
  },
);
