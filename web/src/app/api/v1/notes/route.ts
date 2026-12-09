import { authedRoute } from "@/modules/auth/server/route";
import { NoteInput, NoteView } from "@/contract/notes";
import { createNote, listNotes } from "@/modules/notes/server/notes";
import { json, parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ url, user, db }) =>
  listNotes(db, user.id, {
    view: parseWith(NoteView, url.searchParams.get("view") ?? "active"),
    q: url.searchParams.get("q") ?? undefined,
    tag: url.searchParams.get("tag") ?? undefined,
  }),
);

export const POST = authedRoute(async ({ request, user, db }) =>
  json(await createNote(db, user.id, parseWith(NoteInput, await readJson(request))), { status: 201 }),
);
