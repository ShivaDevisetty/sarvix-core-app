import { PromotionInput } from "@/contract/membership";
import { authedRoute } from "@/modules/auth/server/route";
import { deletePromotion, requireAdmin, updatePromotion } from "@/modules/admin/server/admin";
import { parseWith, readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  updatePromotion(db, await requireAdmin(db, user), params.id, parseWith(PromotionInput, await readJson(request))),
);

export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await deletePromotion(db, await requireAdmin(db, user), params.id);
  return new Response(null, { status: 204 });
});
