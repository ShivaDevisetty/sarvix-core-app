import "server-only";
import { randomToken } from "../crypto";
import type { ProviderFile, StorageDriver } from "./types";

/**
 * Local development provider (STORAGE_DEV_PROVIDER=1, never in production).
 * Bytes live in the dev_storage_blobs table and uploads go to
 * /api/v1/storage/dev-upload/{id}, which speaks the same chunked
 * Content-Range protocol as Google and OneDrive. It lets every screen and
 * test run without provider credentials.
 */

export const DEV_QUOTA = 1024 * 1024 * 1024;

export const devProviderEnabled = () => process.env.STORAGE_DEV_PROVIDER === "1" && process.env.APP_ENV !== "production";

async function sha256Hex(data: Uint8Array) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(data)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Parses "bytes=a-b" into an inclusive range within `size`. */
export function parseRange(header: string | null | undefined, size: number): { start: number; end: number } | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (match[1] === "" && match[2] === "")) return null;
  if (match[1] === "") {
    const suffix = Math.min(Number(match[2]), size);
    return { start: size - suffix, end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  return start <= end && start < size ? { start, end } : null;
}

export const devDriver: StorageDriver = {
  id: "dev",
  label: "Development storage",
  available: devProviderEnabled,

  async ensureRoot() {
    return null;
  },

  async startUpload({ db, userId }, file) {
    const id = randomToken(24);
    await db.devStorageBlob.create({ data: { id, userId, data: new Uint8Array() } });
    return { url: `${file.origin}/api/v1/storage/dev-upload/${id}`, providerFileId: id };
  },

  async getFile({ db, userId }, id) {
    const blob = await db.devStorageBlob.findFirst({ where: { id, userId } });
    if (!blob) return null;
    return {
      id,
      name: id,
      size: blob.data.length,
      mimeType: "application/octet-stream",
      sha256: await sha256Hex(blob.data),
      sarvixFileId: null,
      inRoot: true,
      trashed: false,
    } satisfies ProviderFile;
  },

  async read({ db, userId }, id, rangeHeader) {
    const blob = await db.devStorageBlob.findFirst({ where: { id, userId } });
    if (!blob) return new Response("Not found", { status: 404 });
    const size = blob.data.length;
    const range = parseRange(rangeHeader, size);
    if (rangeHeader && !range) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    const body = range ? blob.data.slice(range.start, range.end + 1) : blob.data;
    return new Response(body, {
      status: range ? 206 : 200,
      headers: {
        "content-length": String(body.length),
        "accept-ranges": "bytes",
        ...(range ? { "content-range": `bytes ${range.start}-${range.end}/${size}` } : {}),
      },
    });
  },

  async rename() {},

  async copy({ db, userId }, id) {
    const blob = await db.devStorageBlob.findFirst({ where: { id, userId } });
    if (!blob) throw new Error("Dev blob not found");
    const copyId = randomToken(24);
    await db.devStorageBlob.create({ data: { id: copyId, userId, data: blob.data } });
    return copyId;
  },

  async remove({ db, userId }, id) {
    await db.devStorageBlob.deleteMany({ where: { id, userId } });
  },

  async quota({ db, userId }) {
    const [row] = await db.$queryRaw<Array<{ used: bigint | null }>>`
      SELECT sum(octet_length(data))::bigint AS used FROM dev_storage_blobs WHERE "userId" = ${userId}`;
    return { used: Number(row?.used ?? 0), total: DEV_QUOTA };
  },

  async listIds({ db, userId }) {
    const rows = await db.devStorageBlob.findMany({ where: { userId }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  },
};
