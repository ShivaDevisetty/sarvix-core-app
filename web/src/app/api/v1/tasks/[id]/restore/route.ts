import { authedRoute } from "@/modules/auth/server/route";
import { restoreTask } from "@/modules/todo/server/tasks";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => restoreTask(db, user.id, params.id));
