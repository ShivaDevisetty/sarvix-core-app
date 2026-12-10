import { GrantMembership } from "@/contract/membership";
import { authedRoute } from "@/modules/auth/server/route";
import { adminGrant, adminRevoke, requireAdmin } from "@/modules/admin/server/admin";
import { parseWith, readJson } from "@/server/api";

export const PUT = authedRoute<{ id: string }>(async ({ request, params, user, db }) => {
  const admin = await requireAdmin(db, user);
  await adminGrant(db, admin, params.id, parseWith(GrantMembership, await readJson(request)));
  return { ok: true };
});

export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  const admin = await requireAdmin(db, user);
  await adminRevoke(db, admin, params.id);
  return new Response(null, { status: 204 });
});
