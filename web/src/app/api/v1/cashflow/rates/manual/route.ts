import { authedRoute } from "@/modules/auth/server/route";
import {
  listManualRates,
  saveManualRate,
} from "@/modules/cashflow/server/ledger";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) =>
  listManualRates(db, user.id),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await saveManualRate(db, user.id, body), { status: 201 });
});
