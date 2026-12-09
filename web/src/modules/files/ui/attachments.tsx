"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Alert, Dialog, Input } from "@/components/ui";
import type { FileList, LinkModule, StorageStatus, StoredFile } from "@/contract/files";
import { api, messageOf } from "@/lib/api-client";
import { ACCEPT, FileIcon } from "./files-app";
import { UploadList } from "./upload-list";
import { formatSize } from "./upload";
import { useUploads } from "./use-uploads";
import { FileViewer } from "./viewer";

/**
 * The attachment strip every module reuses: one camera icon (take a single
 * photo) and one attachment icon (upload a file or pick one already in My
 * Files). Attachments are links, so renaming or moving the file in My Files
 * never breaks them, and the same file can serve many records.
 */
export function Attachments({ module, recordId }: { module: LinkModule; recordId: string }) {
  const [files, setFiles] = useState<StoredFile[]>();
  const [connected, setConnected] = useState<boolean>();
  const [error, setError] = useState<string>();
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<StoredFile>();
  const camera = useRef<HTMLInputElement>(null);
  const device = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const status = await api<StorageStatus>("/api/v1/storage");
      setConnected(status.connection?.status === "connected");
      if (status.connection) setFiles((await api<{ files: StoredFile[] }>(`/api/v1/files/attachments?module=${module}&recordId=${recordId}`)).files);
      else setFiles([]);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [module, recordId]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const uploads = useUploads(() => void load());
  const add = (list: globalThis.FileList | null) => {
    setMenu(false);
    if (list?.length) uploads.add(Array.from(list), { attachTo: { module, recordId } });
  };

  const detach = async (file: StoredFile) => {
    try {
      await api("/api/v1/files/attachments", { method: "DELETE", body: { fileId: file.id, module, recordId } });
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const attachExisting = async (file: StoredFile) => {
    setPicking(false);
    try {
      await api("/api/v1/files/attachments", { method: "POST", body: { fileId: file.id, module, recordId } });
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <section aria-label="Attachments" className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <h3 className="mr-auto text-sm font-medium text-muted">Attachments</h3>
        {connected && (
          <>
            <button type="button" onClick={() => camera.current?.click()} aria-label="Take a photo" title="Take a photo" className="rounded-lg p-2 hover:bg-surface-raised">
              <Icon name="camera" className="size-5" />
            </button>
            <div className="relative">
              <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Attach a file" title="Attach a file" className="rounded-lg p-2 hover:bg-surface-raised">
                <Icon name="paperclip" className="size-5" />
              </button>
              {menu && (
                <div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-border bg-surface p-1 text-sm shadow-lg">
                  <button type="button" onClick={() => device.current?.click()} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-raised">
                    Upload from this device
                  </button>
                  <button type="button" onClick={() => (setMenu(false), setPicking(true))} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-raised">
                    Choose from My Files
                  </button>
                </div>
              )}
            </div>
            <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Photo to attach" onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
            <input ref={device} type="file" multiple accept={ACCEPT} className="hidden" aria-label="Files to attach" onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
          </>
        )}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {connected === false && (
        <p className="text-sm text-muted">
          <Link href="/files" className="text-primary hover:underline">
            Connect your storage in My Files
          </Link>{" "}
          to attach photos and documents.
        </p>
      )}
      <UploadList items={uploads.items} onRetry={uploads.retry} onDismiss={uploads.dismiss} />
      {files && files.length > 0 && (
        <ul className="flex flex-col gap-1">
          {files.map((file) => (
            <li key={file.id} className="flex items-center gap-2 rounded-xl border border-border px-2 py-1">
              <button type="button" onClick={() => setOpen(file)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                <FileIcon file={file} size="size-8" />
                <span className="min-w-0">
                  <span className="block truncate text-sm">{file.name}</span>
                  <span className="text-xs text-muted">{file.status === "missing" ? "Missing from storage" : formatSize(file.size)}</span>
                </span>
              </button>
              <button type="button" onClick={() => detach(file)} aria-label={`Remove ${file.name} from this item`} title="Remove from this item (stays in My Files)" className="rounded-lg p-1.5 text-muted hover:bg-surface-raised">
                <Icon name="close" className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <FileViewer file={open} onClose={() => setOpen(undefined)} />}
      <PickFile open={picking} exclude={files ?? []} onClose={() => setPicking(false)} onPick={attachExisting} />
    </section>
  );
}

function PickFile({ open, exclude, onClose, onPick }: { open: boolean; exclude: StoredFile[]; onClose: () => void; onPick: (f: StoredFile) => void }) {
  const [q, setQ] = useState("");
  const [files, setFiles] = useState<StoredFile[]>();
  useEffect(() => {
    if (!open) return;
    let live = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ view: q.trim() ? "all" : "recent" });
      if (q.trim()) params.set("q", q.trim());
      api<FileList>(`/api/v1/files?${params}`).then(
        (r) => live && setFiles(r.files),
        () => live && setFiles([]),
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, q]);
  const taken = new Set(exclude.map((f) => f.id));
  const list = (files ?? []).filter((f) => !taken.has(f.id) && f.status === "ready");
  return (
    <Dialog open={open} title="Choose from My Files" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <Input type="search" placeholder="Search by name" aria-label="Search My Files" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {!q.trim() && <p className="text-xs text-muted">Recent files</p>}
        <ul className="flex flex-col">
          {list.map((file) => (
            <li key={file.id}>
              <button type="button" onClick={() => onPick(file)} className="flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-surface-raised">
                <FileIcon file={file} size="size-8" />
                <span className="min-w-0 truncate">{file.name}</span>
              </button>
            </li>
          ))}
        </ul>
        {files && !list.length && <p className="text-sm text-muted">No files found.</p>}
      </div>
    </Dialog>
  );
}
