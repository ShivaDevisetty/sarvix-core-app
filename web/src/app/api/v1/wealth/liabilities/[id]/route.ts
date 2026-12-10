import { authedRoute } from "@/modules/auth/server/route";
import { deleteLiability, saveLiability } from "@/modules/wealth/server/wealth";
import { readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return saveLiability(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteLiability(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
