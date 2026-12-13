import { authedRoute } from "@/modules/auth/server/route";
import { StartUploadRequest } from "@/contract/files";
import { startUpload } from "@/modules/files/server/files";
import { appUrl } from "@/modules/storage/server/connection";
import { json, parseWith, readJson } from "@/server/api";

export const POST = authedRoute(async ({ request, user, db }) => {
  const input = parseWith(StartUploadRequest, await readJson(request));
  const result = await startUpload(db, user.id, input, request.headers.get("origin") ?? appUrl(request));
  return json(result, { status: result.kind === "upload" ? 201 : 200 });
});
