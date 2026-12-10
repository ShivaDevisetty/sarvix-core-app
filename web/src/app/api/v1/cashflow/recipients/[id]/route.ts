import { authedRoute } from "@/modules/auth/server/route";
import {
  deleteRecipient,
  saveRecipient,
} from "@/modules/cashflow/server/ledger";
import { readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return saveRecipient(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await deleteRecipient(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
