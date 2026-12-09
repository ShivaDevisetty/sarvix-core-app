import { authedRoute } from "@/modules/auth/server/route";
import { copyFile } from "@/modules/files/server/files";
import { json } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => json(await copyFile(db, user.id, params.id), { status: 201 }));
