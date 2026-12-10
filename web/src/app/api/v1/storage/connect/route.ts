import { authedRoute } from "@/modules/auth/server/route";
import { ConnectStorageRequest } from "@/contract/files";
import { startConnect } from "@/modules/storage/server/connection";
import { parseWith, readJson } from "@/server/api";

export const POST = authedRoute(async ({ request, user, db }) => {
  const { provider } = parseWith(ConnectStorageRequest, await readJson(request));
  return { url: await startConnect(db, user.id, provider, request) };
});
