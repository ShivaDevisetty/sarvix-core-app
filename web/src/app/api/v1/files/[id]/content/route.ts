import { authedRoute } from "@/modules/auth/server/route";
import { fileContent } from "@/modules/files/server/files";

export const GET = authedRoute<{ id: string }>(async ({ request, params, user, db }) => fileContent(db, user.id, params.id, request));
