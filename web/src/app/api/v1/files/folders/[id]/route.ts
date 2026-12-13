import { authedRoute } from "@/modules/auth/server/route";
import { UpdateFolderRequest } from "@/contract/files";
import { deleteFolder, updateFolder } from "@/modules/files/server/files";
import { parseWith, readJson } from "@/server/api";

type P = { id: string };

export const PATCH = authedRoute<P>(async ({ request, params, user, db }) =>
  updateFolder(db, user.id, params.id, parseWith(UpdateFolderRequest, await readJson(request))),
);

export const DELETE = authedRoute<P>(async ({ params, user, db }) => {
  await deleteFolder(db, user.id, params.id);
  return new Response(null, { status: 204 });
});
