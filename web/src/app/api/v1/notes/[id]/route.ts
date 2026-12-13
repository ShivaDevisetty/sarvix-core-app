import { authedRoute } from "@/modules/auth/server/route";
import { NoteInput } from "@/contract/notes";
import { deleteNote, getNote, toNote, updateNote } from "@/modules/notes/server/notes";
import { parseWith, readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(async ({ params, user, db }) => toNote(await getNote(db, user.id, params.id)));

export const PATCH = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  updateNote(db, user.id, params.id, parseWith(NoteInput, await readJson(request))),
);

/** First call moves the note to Recently Deleted; a second removes it for good. */
export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await deleteNote(db, user.id, params.id);
  return new Response(null, { status: 204 });
});
