import { authedRoute } from "@/modules/auth/server/route";
import { insights } from "@/modules/cashflow/server/reports";

export const GET = authedRoute(async ({ user, db, url }) =>
  insights(db, user.id, {
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
  }),
);
