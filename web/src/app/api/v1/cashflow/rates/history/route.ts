import { authedRoute } from "@/modules/auth/server/route";
import { RateHistoryQuery } from "@/contract/cashflow";
import { answerHistory } from "@/modules/cashflow/server/rates";
import { q } from "@/modules/cashflow/server/http";

export const GET = authedRoute(async ({ user, db, url }) =>
  answerHistory(db, user.id, q(RateHistoryQuery, url)),
);
