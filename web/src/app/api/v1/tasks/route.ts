import { authedRoute } from "@/modules/auth/server/route";
import { TaskInput, TaskView } from "@/contract/todo";
import { createTask, listTasks } from "@/modules/todo/server/tasks";
import { json, parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ url, user, db }) =>
  listTasks(db, user.id, {
    view: parseWith(TaskView, url.searchParams.get("view") ?? "all"),
    q: url.searchParams.get("q") ?? undefined,
    tag: url.searchParams.get("tag") ?? undefined,
  }),
);

export const POST = authedRoute(async ({ request, user, db }) =>
  json(await createTask(db, user.id, parseWith(TaskInput, await readJson(request))), { status: 201 }),
);
