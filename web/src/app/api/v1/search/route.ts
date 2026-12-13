import { authedRoute } from "@/modules/auth/server/route";
import { search } from "@/modules/search/server/search";

export const GET = authedRoute(async ({ url, user, db }) => {
  const query = url.searchParams.get("q") ?? "";
  return { query, hits: await search(db, user.id, query) };
});
