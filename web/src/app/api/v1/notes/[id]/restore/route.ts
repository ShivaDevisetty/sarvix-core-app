import { authedRoute } from "@/modules/auth/server/route";
import { restoreNote } from "@/modules/notes/server/notes";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => restoreNote(db, user.id, params.id));
