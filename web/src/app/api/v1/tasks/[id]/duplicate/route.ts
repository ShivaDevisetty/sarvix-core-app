import { authedRoute } from "@/modules/auth/server/route";
import { duplicateTask } from "@/modules/todo/server/tasks";
import { json } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => json(await duplicateTask(db, user.id, params.id), { status: 201 }));
