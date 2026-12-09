"use client";

import { MAX_FILE_SIZE, PROTECTED_MODULES, type AttachTo, type StartUploadResponse, type StoredFile } from "@/contract/files";
import { api, ApiCallError } from "@/lib/api-client";
import { ruleFor } from "../types";

export type UploadResult = { kind: "uploaded" | "duplicate"; file: StoredFile };

/** Refuses files the server would refuse, before hashing them. */
export function checkFile(file: File): string | undefined {
  if (!ruleFor(file.name)) return `My Files does not accept ${file.name.includes(".") ? `.${file.name.split(".").pop()}` : "files without an extension"}.`;
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_FILE_SIZE) return `Files can be up to ${MAX_FILE_SIZE / 1024 / 1024} MB.`;
}

async function sha256(file: File) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** PUTs one chunk; resolves with the response status and body. */
function putChunk(url: string, chunk: Blob, range: string, onProgress: (sent: number) => void, signal?: AbortSignal) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Range", range);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText });
    xhr.onerror = () => reject(new Error("The upload was interrupted. Check your connection and retry."));
    xhr.onabort = () => reject(new DOMException("Cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(chunk);
  });
}

/**
 * Uploads a file straight to the customer's storage (docs/adr/0013): the
 * server opens a resumable session, the browser sends the bytes in chunks,
 * then the server checks what arrived.
 */
export async function uploadFile(
  file: File,
  options: { folderId?: string | null; attachTo?: AttachTo; allowDuplicate?: boolean; onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<UploadResult> {
  // Encrypted Vault and My IDs uploads are opaque .sxv files; only their size is checked.
  const encrypted = options.attachTo && PROTECTED_MODULES.includes(options.attachTo.module);
  const problem = encrypted ? (file.size > MAX_FILE_SIZE ? `Files can be up to ${MAX_FILE_SIZE / 1024 / 1024} MB.` : undefined) : checkFile(file);
  if (problem) throw new ApiCallError(415, "unsupported_type", problem);
  options.onProgress?.(0);
  const started = await api<StartUploadResponse>("/api/v1/files/uploads", {
    method: "POST",
    body: {
      name: file.name,
      size: file.size,
      mimeType: file.type || "application/octet-stream",
      sha256: await sha256(file),
      folderId: options.folderId ?? null,
      attachTo: options.attachTo,
      allowDuplicate: options.allowDuplicate,
    },
  });
  if (started.kind === "duplicate") {
    options.onProgress?.(1);
    return { kind: "duplicate", file: started.file };
  }

  try {
    const { url, chunkSize } = started.upload;
    let final: { id?: string } | undefined;
    for (let at = 0; at < file.size; at += chunkSize) {
      const end = Math.min(at + chunkSize, file.size);
      const result = await putChunk(
        url,
        file.slice(at, end),
        `bytes ${at}-${end - 1}/${file.size}`,
        (sent) => options.onProgress?.(Math.min(0.99, (at + sent) / file.size)),
        options.signal,
      );
      if (result.status === 200 || result.status === 201) final = JSON.parse(result.body || "{}");
      else if (result.status !== 308 && result.status !== 202) throw new Error(`Your storage refused the upload (${result.status}).`);
    }
    if (!final?.id) throw new Error("Your storage did not confirm the upload.");
    const done = await api<StoredFile>(`/api/v1/files/${started.file.id}/complete`, { method: "POST", body: { providerFileId: final.id } });
    options.onProgress?.(1);
    return { kind: "uploaded", file: done };
  } catch (error) {
    await api(`/api/v1/files/${started.file.id}/cancel`, { method: "POST" }).catch(() => undefined);
    throw error;
  }
}

export const contentUrl = (id: string, extra = "") => `/api/v1/files/${id}/content${extra}`;

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
