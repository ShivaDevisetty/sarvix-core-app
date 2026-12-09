import { ChoosePlanRequest } from "@/contract/membership";
import { authedRoute } from "@/modules/auth/server/route";
import { choosePlan, membershipStatus } from "@/modules/membership/server/membership";
import { parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => membershipStatus(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) => choosePlan(db, user.id, parseWith(ChoosePlanRequest, await readJson(request)).plan));
