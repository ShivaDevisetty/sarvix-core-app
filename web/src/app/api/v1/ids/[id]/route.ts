import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { UpdateIdDocument } from "@/contract/vault";
import { deleteDoc, updateDoc } from "@/modules/ids/server/ids";

export const PATCH = authedRoute<{ id: string }>(async ({ request, user, db, params }) =>
  updateDoc(db, user.id, params.id, parseWith(UpdateIdDocument, await readJson(request))),
);

export const DELETE = authedRoute<{ id: string }>(({ url, user, db, params }) => deleteDoc(db, user.id, params.id, url.searchParams.get("force") === "1"));
