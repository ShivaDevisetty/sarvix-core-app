import { authedRoute } from "@/modules/auth/server/route";
import { BulkTaskRequest } from "@/contract/todo";
import { bulkUpdate } from "@/modules/todo/server/tasks";
import { parseWith, readJson } from "@/server/api";

export const POST = authedRoute(async ({ request, user, db }) => bulkUpdate(db, user.id, parseWith(BulkTaskRequest, await readJson(request))));
