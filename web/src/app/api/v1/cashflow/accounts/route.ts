import { authedRoute } from "@/modules/auth/server/route";
import { listAccounts } from "@/modules/cashflow/server/ledger";
import { addAccount } from "@/modules/cashflow/server/planning";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) =>
  listAccounts(db, user.id),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await addAccount(db, user.id, body), { status: 201 });
});
