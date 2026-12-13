import { PlanInput } from "@/contract/membership";
import { authedRoute } from "@/modules/auth/server/route";
import { requireAdmin, updatePlan } from "@/modules/admin/server/admin";
import { parseWith, readJson } from "@/server/api";

export const PATCH = authedRoute<{ key: string }>(async ({ request, params, user, db }) =>
  updatePlan(db, await requireAdmin(db, user), params.key, parseWith(PlanInput, await readJson(request))),
);
