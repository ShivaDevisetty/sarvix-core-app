import { authedRoute } from "@/modules/auth/server/route";
import { deleteForever } from "@/modules/files/server/files";

export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await deleteForever(db, user.id, params.id);
  return new Response(null, { status: 204 });
});
