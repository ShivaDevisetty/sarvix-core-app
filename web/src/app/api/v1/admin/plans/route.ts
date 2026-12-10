import { authedRoute } from "@/modules/auth/server/route";
import { listAdminPlans, requireAdmin } from "@/modules/admin/server/admin";

export const GET = authedRoute(async ({ user, db }) => {
  await requireAdmin(db, user);
  return { plans: await listAdminPlans(db) };
});
