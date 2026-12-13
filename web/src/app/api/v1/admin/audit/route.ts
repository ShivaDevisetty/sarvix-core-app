import { authedRoute } from "@/modules/auth/server/route";
import { auditLog, requireAdmin } from "@/modules/admin/server/admin";

export const GET = authedRoute(async ({ url, user, db }) => {
  await requireAdmin(db, user);
  return auditLog(db, url.searchParams.get("cursor"));
});
