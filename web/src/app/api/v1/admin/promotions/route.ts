import { PromotionInput } from "@/contract/membership";
import { authedRoute } from "@/modules/auth/server/route";
import { createPromotion, listPromotions, requireAdmin } from "@/modules/admin/server/admin";
import { parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => {
  await requireAdmin(db, user);
  return listPromotions(db);
});

export const POST = authedRoute(async ({ request, user, db }) =>
  createPromotion(db, await requireAdmin(db, user), parseWith(PromotionInput, await readJson(request))),
);
