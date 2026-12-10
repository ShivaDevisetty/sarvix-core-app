import { authedRoute } from "@/modules/auth/server/route";
import { cancelUpload } from "@/modules/files/server/files";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await cancelUpload(db, user.id, params.id);
  return new Response(null, { status: 204 });
});
