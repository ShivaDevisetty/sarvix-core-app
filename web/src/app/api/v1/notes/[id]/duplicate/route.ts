import { authedRoute } from "@/modules/auth/server/route";
import { duplicateNote } from "@/modules/notes/server/notes";
import { json } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => json(await duplicateNote(db, user.id, params.id), { status: 201 }));
