import { authedRoute } from "@/modules/auth/server/route";
import {
  deleteAsset,
  getAsset,
  saveAsset,
} from "@/modules/wealth/server/wealth";
import { readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  getAsset(db, user.id, params.id),
);
export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return saveAsset(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteAsset(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
