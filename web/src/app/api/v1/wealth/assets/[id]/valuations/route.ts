import { authedRoute } from "@/modules/auth/server/route";
import { addValuation } from "@/modules/wealth/server/wealth";
import { json, readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return json(await addValuation(db, user.id, params.id, body), {
      status: 201,
    });
  },
);
