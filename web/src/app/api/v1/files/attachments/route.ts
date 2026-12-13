import { authedRoute } from "@/modules/auth/server/route";
import { AttachTo, LinkRequest } from "@/contract/files";
import { link, listAttachments, unlink } from "@/modules/files/server/files";
import { parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ url, user, db }) => {
  const to = parseWith(AttachTo, { module: url.searchParams.get("module"), recordId: url.searchParams.get("recordId") });
  return listAttachments(db, user.id, to.module, to.recordId);
});

/** Attaches an existing file to a record (no new upload). */
export const POST = authedRoute(async ({ request, user, db }) => {
  const { fileId, ...to } = parseWith(LinkRequest, await readJson(request));
  await link(db, user.id, fileId, to);
  return new Response(null, { status: 204 });
});

/** Detaches a file from a record; the file stays in My Files. */
export const DELETE = authedRoute(async ({ request, user, db }) => {
  const { fileId, ...to } = parseWith(LinkRequest, await readJson(request));
  await unlink(db, user.id, fileId, to);
  return new Response(null, { status: 204 });
});
