import { authedRoute } from "@/modules/auth/server/route";
import { getNote, noteToMarkdown, toNote } from "@/modules/notes/server/notes";

export const GET = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  const note = toNote(await getNote(db, user.id, params.id));
  const name = (note.title || "note").replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "note";
  return new Response(noteToMarkdown(note), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="${name}.md"`,
      "cache-control": "no-store",
    },
  });
});
