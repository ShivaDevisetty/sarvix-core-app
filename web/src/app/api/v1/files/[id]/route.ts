import { authedRoute } from "@/modules/auth/server/route";
import { UpdateFileRequest } from "@/contract/files";
import { fileDetails, trashFile, updateFile } from "@/modules/files/server/files";
import { parseWith, readJson } from "@/server/api";

type P = { id: string };

export const GET = authedRoute<P>(async ({ params, user, db }) => fileDetails(db, user.id, params.id));

export const PATCH = authedRoute<P>(async ({ request, params, user, db }) =>
  updateFile(db, user.id, params.id, parseWith(UpdateFileRequest, await readJson(request))),
);

/** Moves the file to Trash; `?force=1` when it is attached to records. */
export const DELETE = authedRoute<P>(async ({ url, params, user, db }) => {
  await trashFile(db, user.id, params.id, url.searchParams.get("force") === "1");
  return new Response(null, { status: 204 });
});
