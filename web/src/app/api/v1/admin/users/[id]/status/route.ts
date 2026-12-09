import { SetDisabled } from "@/contract/membership";
import { authedRoute } from "@/modules/auth/server/route";
import { requireAdmin, setDisabled } from "@/modules/admin/server/admin";
import { parseWith, readJson } from "@/server/api";

export const PUT = authedRoute<{ id: string }>(async ({ request, params, user, db }) => {
  const admin = await requireAdmin(db, user);
  await setDisabled(db, admin, params.id, parseWith(SetDisabled, await readJson(request)).disabled);
  return { ok: true };
});
