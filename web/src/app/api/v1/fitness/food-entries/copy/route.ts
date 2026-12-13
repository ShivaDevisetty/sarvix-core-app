import { authedRoute } from "@/modules/auth/server/route";
import { CopyEntriesRequest } from "@/contract/fitness";
import { copyEntries } from "@/modules/fitness/server/fitness";
import { json, parseWith, readJson } from "@/server/api";

export const POST = authedRoute(async ({ request, user, db }) => json(await copyEntries(db, user.id, parseWith(CopyEntriesRequest, await readJson(request))), { status: 201 }));
