import { authedRoute } from "@/modules/auth/server/route";
import { debtSchedule } from "@/modules/cashflow/server/planning";

export const GET = authedRoute<{ id: string }>(
  async ({ user, db, params, url }) =>
    debtSchedule(db, user.id, params.id, url.searchParams.get("payment")),
);
