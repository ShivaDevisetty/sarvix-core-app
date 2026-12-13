import { authedRoute } from "@/modules/auth/server/route";
import { bulkTxns } from "@/modules/cashflow/server/ledger";
import { readJson } from "@/server/api";

export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return bulkTxns(db, user.id, body);
});
