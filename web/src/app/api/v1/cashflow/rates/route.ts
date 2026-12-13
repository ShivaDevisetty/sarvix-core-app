import { authedRoute } from "@/modules/auth/server/route";
import { RateQuery } from "@/contract/cashflow";
import { answerRate } from "@/modules/cashflow/server/rates";
import { q } from "@/modules/cashflow/server/http";

export const GET = authedRoute(async ({ user, db, url }) =>
  answerRate(db, user.id, q(RateQuery, url)),
);
