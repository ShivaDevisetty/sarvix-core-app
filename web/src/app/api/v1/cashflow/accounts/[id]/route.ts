import { authedRoute } from "@/modules/auth/server/route";
import { getAccount } from "@/modules/cashflow/server/ledger";
import {
  changeAccount,
  removeAccount,
} from "@/modules/cashflow/server/planning";
import { readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  getAccount(db, user.id, params.id),
);
export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return changeAccount(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await removeAccount(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
