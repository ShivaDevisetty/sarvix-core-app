"use client";

/**
 * Encrypted attachments for Vault items and My IDs documents. Each file gets
 * its own random key, kept inside the record's secret blob; the bytes are
 * sealed on the device and uploaded as an opaque protected file, so My Files
 * never sees the content, name or type.
 */
import { api } from "@/lib/api-client";
import { uploadFile, contentUrl } from "@/modules/files/ui/upload";
import { AAD, fromB64, openFile, randomBytes, sealFile, toB64 } from "./crypto";
import type { AttachmentRef } from "./items";

export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

export async function encryptAndUpload(module: "vault" | "id", recordId: string, file: File, onProgress?: (f: number) => void): Promise<AttachmentRef> {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error("Attachments can be up to 50 MB");
  const id = globalThis.crypto.randomUUID();
  const key = randomBytes(32);
  try {
    const sealed = await sealFile(key, new Uint8Array(await file.arrayBuffer()), AAD.fileBody(id));
    const blob = new File([sealed as BlobPart], `${id}.sxv`, { type: "application/octet-stream" });
    const result = await uploadFile(blob, { attachTo: { module, recordId }, allowDuplicate: true, onProgress });
    return { id, fileId: result.file.id, name: file.name, mime: file.type || "application/octet-stream", size: file.size, key: toB64(key) };
  } finally {
    key.fill(0);
  }
}

/** Downloads and decrypts. Throws if the bytes were changed in storage. */
export async function decryptAttachment(ref: AttachmentRef): Promise<Blob> {
  const res = await fetch(contentUrl(ref.fileId), { credentials: "same-origin" });
  if (!res.ok) throw new Error(res.status === 404 ? "This attachment is no longer in your storage" : "Could not download the attachment");
  const key = fromB64(ref.key);
  try {
    const plain = await openFile(key, new Uint8Array(await res.arrayBuffer()), AAD.fileBody(ref.id));
    return new Blob([plain as BlobPart], { type: ref.mime });
  } catch {
    throw new Error("This attachment could not be verified. It may have been changed or damaged in storage.");
  } finally {
    key.fill(0);
  }
}

/** Removes the stored ciphertext (Trash, then for good). */
export async function deleteAttachmentFile(ref: AttachmentRef) {
  await api(`/api/v1/files/${ref.fileId}?force=1`, { method: "DELETE" }).catch(() => undefined);
  await api(`/api/v1/files/${ref.fileId}/permanent`, { method: "DELETE" }).catch(() => undefined);
}
