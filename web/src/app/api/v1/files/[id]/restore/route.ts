import { authedRoute } from "@/modules/auth/server/route";
import { restoreFile } from "@/modules/files/server/files";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => restoreFile(db, user.id, params.id));
