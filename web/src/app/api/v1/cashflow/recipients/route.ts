import { authedRoute } from "@/modules/auth/server/route";
import {
  listRecipients,
  saveRecipient,
} from "@/modules/cashflow/server/ledger";
import { json, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) =>
  listRecipients(db, user.id),
);
export const POST = authedRoute(async ({ user, db, request }) => {
  const body = await readJson(request);
  return json(await saveRecipient(db, user.id, null, body), { status: 201 });
});
