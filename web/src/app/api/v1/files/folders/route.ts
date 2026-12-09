import { authedRoute } from "@/modules/auth/server/route";
import { FolderInput } from "@/contract/files";
import { createFolder, listFolders } from "@/modules/files/server/files";
import { json, parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => ({ folders: await listFolders(db, user.id) }));

export const POST = authedRoute(async ({ request, user, db }) =>
  json(await createFolder(db, user.id, parseWith(FolderInput, await readJson(request))), { status: 201 }),
);
