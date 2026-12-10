import { authedRoute } from "@/modules/auth/server/route";
import { Range } from "@/contract/fitness";
import { insights } from "@/modules/fitness/server/fitness";
import { parseWith } from "@/server/api";

export const GET = authedRoute(async ({ url, user, db }) => {
  const { from, to } = parseWith(Range, Object.fromEntries(url.searchParams));
  return insights(db, user.id, from, to);
});
