import "server-only";
import { MAX_FILE_SIZE } from "@/contract/files";
import { requireDb } from "@/server/db";
import { devProviderEnabled } from "./drivers/dev";

/**
 * Receives chunks for the dev provider with the same protocol as Google and
 * OneDrive: `Content-Range: bytes a-b/total`; intermediate chunks answer
 * 308, the last one 201 with `{ id }`. The unguessable id in the URL is the
 * permission, as with the providers' upload URLs.
 */
export async function devUpload(request: Request, id: string) {
  if (!devProviderEnabled()) return new Response("Not found", { status: 404 });
  const db = requireDb();
  const match = request.headers.get("content-range")?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
  if (!match) return new Response("Content-Range required", { status: 400 });
  const [start, end, total] = match.slice(1).map(Number) as [number, number, number];
  const chunk = new Uint8Array(await request.arrayBuffer());
  if (total > MAX_FILE_SIZE || end - start + 1 !== chunk.length || end >= total) return new Response("Bad range", { status: 400 });

  const [blob] = await db.$queryRaw<Array<{ length: number }>>`
    SELECT octet_length(data)::int AS length FROM dev_storage_blobs WHERE id = ${id}`;
  if (!blob) return new Response("Not found", { status: 404 });
  if (start !== 0 && start !== blob.length) return new Response(null, { status: 308, headers: { range: `bytes=0-${blob.length - 1}` } });

  if (start === 0) await db.$executeRaw`UPDATE dev_storage_blobs SET data = ${chunk} WHERE id = ${id}`;
  else await db.$executeRaw`UPDATE dev_storage_blobs SET data = data || ${chunk} WHERE id = ${id}`;

  if (end + 1 < total) return new Response(null, { status: 308, headers: { range: `bytes=0-${end}` } });
  return Response.json({ id }, { status: 201 });
}
