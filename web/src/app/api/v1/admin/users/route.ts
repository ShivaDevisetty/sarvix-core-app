import { authedRoute } from "@/modules/auth/server/route";
import { listUsers, requireAdmin } from "@/modules/admin/server/admin";

export const GET = authedRoute(async ({ url, user, db }) => {
  await requireAdmin(db, user);
  return listUsers(db, url.searchParams.get("q"), url.searchParams.get("cursor"));
});
