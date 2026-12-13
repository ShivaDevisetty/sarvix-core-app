import { authedRoute } from "@/modules/auth/server/route";
import { CompleteUploadRequest } from "@/contract/files";
import { completeUpload } from "@/modules/files/server/files";
import { parseWith, readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ request, params, user, db }) => {
  const { providerFileId } = parseWith(CompleteUploadRequest, await readJson(request));
  return completeUpload(db, user.id, params.id, providerFileId);
});
