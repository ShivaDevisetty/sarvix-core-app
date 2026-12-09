import { authedRoute } from "@/modules/auth/server/route";
import { LogMealRequest } from "@/contract/fitness";
import { logSavedMeal } from "@/modules/fitness/server/fitness";
import { json, parseWith, readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  json(await logSavedMeal(db, user.id, params.id, parseWith(LogMealRequest, await readJson(request))), { status: 201 }),
);
