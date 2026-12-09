import { AppConfigInput } from "@/contract/membership";
import { authedRoute } from "@/modules/auth/server/route";
import { adminConfig, requireAdmin, updateConfig } from "@/modules/admin/server/admin";
import { parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => {
  await requireAdmin(db, user);
  return adminConfig(db);
});

export const PATCH = authedRoute(async ({ request, user, db }) =>
  updateConfig(db, await requireAdmin(db, user), parseWith(AppConfigInput, await readJson(request))),
);
