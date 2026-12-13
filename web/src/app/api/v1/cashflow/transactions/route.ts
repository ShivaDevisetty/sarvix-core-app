import { authedRoute } from "@/modules/auth/server/route";
import { TxnQuery } from "@/contract/cashflow";
import { listTxns } from "@/modules/cashflow/server/ledger";
import { addTransaction } from "@/modules/cashflow/server/planning";
import { json, readJson } from "@/server/api";
import { q } from "@/modules/cashflow/server/http";

export const GET = authedRoute(async ({ user, db, url }) =>
  listTxns(db, user.id, q(TxnQuery, url)),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await addTransaction(db, user.id, body), { status: 201 });
});
