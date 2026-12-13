import { authedRoute } from "@/modules/auth/server/route";
import { StepToTaskRequest } from "@/contract/journey";
import { stepToTask } from "@/modules/journey/server/journey";
import { json, parseWith, readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  json(await stepToTask(db, user.id, params.id, parseWith(StepToTaskRequest, await readJson(request)).stepId), { status: 201 }),
);
