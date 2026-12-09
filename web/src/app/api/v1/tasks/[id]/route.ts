import { authedRoute } from "@/modules/auth/server/route";
import { TaskInput } from "@/contract/todo";
import { deleteTask, getTask, updateTask } from "@/modules/todo/server/tasks";
import { parseWith, readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(async ({ params, user, db }) => getTask(db, user.id, params.id));

/** `completed: true` on a repeating task also creates the next one. */
export const PATCH = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  updateTask(db, user.id, params.id, parseWith(TaskInput, await readJson(request))),
);

export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await deleteTask(db, user.id, params.id);
  return new Response(null, { status: 204 });
});
