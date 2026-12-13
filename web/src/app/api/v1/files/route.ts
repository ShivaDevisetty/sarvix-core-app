import { authedRoute } from "@/modules/auth/server/route";
import { FileListQuery } from "@/contract/files";
import { listFiles } from "@/modules/files/server/files";
import { parseWith } from "@/server/api";

export const GET = authedRoute(async ({ url, user, db }) =>
  listFiles(db, user.id, parseWith(FileListQuery, Object.fromEntries(url.searchParams))),
);
