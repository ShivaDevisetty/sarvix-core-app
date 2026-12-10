import { authedRoute } from "@/modules/auth/server/route";
import { FinanceProfileInput } from "@/contract/cashflow";
import { getProfile } from "@/modules/cashflow/server/common";
import { updateProfile } from "@/modules/cashflow/server/ledger";
import { parseWith } from "@/server/api";
import { readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => getProfile(db, user.id));
export const PATCH = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return updateProfile(db, user.id, parseWith(FinanceProfileInput, body));
});
