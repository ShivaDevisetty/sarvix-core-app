import { authedRoute } from "@/modules/auth/server/route";
import {
  discardImport,
  getImport,
  patchImportRows,
} from "@/modules/cashflow/server/reports";
import { readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  getImport(db, user.id, params.id),
);
export const PATCH = authedRoute<{ id: string }>(
  async ({ user, db, params, request }) => {
    const body = await readJson(request);
    return patchImportRows(db, user.id, params.id, body);
  },
);
export const DELETE = authedRoute<{ id: string }>(
  async ({ user, db, params }) => {
    await discardImport(db, user.id, params.id);
    return new Response(null, { status: 204 });
  },
);
