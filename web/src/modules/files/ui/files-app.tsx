"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Alert, Button, Dialog, EmptyState, Field, Input, Select } from "@/components/ui";
import {
  FILE_CATEGORIES,
  type FileList,
  type Folder,
  type StorageProvider,
  type StorageStatus,
  type StoredFile,
} from "@/contract/files";
import { api, ApiCallError, messageOf } from "@/lib/api-client";
import { ACCEPTED_EXTENSIONS } from "../types";
import { UploadList } from "./upload-list";
import { contentUrl, formatSize } from "./upload";
import { useUploads } from "./use-uploads";
import { FileViewer } from "./viewer";

type View = "all" | "recent" | "hidden" | "trash" | "duplicates";
const VIEWS: Array<{ id: View; label: string }> = [
  { id: "all", label: "Files" },
  { id: "recent", label: "Recent" },
  { id: "hidden", label: "Hidden" },
  { id: "trash", label: "Trash" },
  { id: "duplicates", label: "Duplicates" },
];
const PROVIDERS: Record<StorageProvider, { name: string; text: string }> = {
  google: { name: "Google Drive", text: "Recommended. Files go to a “Sarvix Core” folder in your Drive; Sarvix sees only the files it adds." },
  onedrive: { name: "OneDrive", text: "Files go to Apps › Sarvix Core in your OneDrive; Sarvix sees only that folder." },
  dev: { name: "Development storage", text: "Local development only: files are kept in the dev database." },
};
export const ACCEPT = ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(",");
const isImage = (f: StoredFile) => f.category === "image" && /\.(jpe?g|png|gif|webp)$/i.test(f.name);

export function FilesApp({ initialFileId }: { initialFileId?: string }) {
  const [status, setStatus] = useState<StorageStatus>();
  const [error, setError] = useState<string>();

  const loadStatus = useCallback(() => {
    api<StorageStatus>("/api/v1/storage").then(setStatus, (e) => setError(messageOf(e)));
  }, []);
  useEffect(() => {
    const timer = setTimeout(loadStatus, 0);
    // Coming back from a provider sign-in in another tab.
    const onFocus = () => loadStatus();
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadStatus]);

  const connect = async (provider: StorageProvider) => {
    setError(undefined);
    try {
      const { url } = await api<{ url: string }>("/api/v1/storage/connect", { method: "POST", body: { provider } });
      window.location.assign(url);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  if (!status) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold">My Files</h1>
        {error ? <Alert tone="error">{error}</Alert> : <p className="text-muted">Loading…</p>}
      </div>
    );
  }
  if (!status.connection) return <StorageSetup status={status} error={error} onConnect={connect} />;
  return <FileBrowser status={status} onStatus={loadStatus} onReconnect={() => connect(status.connection!.provider)} initialFileId={initialFileId} />;
}

function StorageSetup({ status, error, onConnect }: { status: StorageStatus; error?: string; onConnect: (p: StorageProvider) => void }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5">
      <h1 className="text-2xl font-semibold">My Files</h1>
      <div>
        <h2 className="text-lg font-medium">Choose where your files live</h2>
        <p className="mt-1 text-muted">
          Sarvix keeps your documents in your own cloud storage, not on Sarvix servers. <strong className="text-text">You choose once</strong>: the provider cannot be switched later.
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-col gap-3">
        {status.providers.map(({ id, available }) => (
          <button
            key={id}
            type="button"
            disabled={!available}
            onClick={() => onConnect(id)}
            className="flex items-start gap-3 rounded-2xl border border-border bg-surface p-4 text-left hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Icon name="cloud" className="mt-0.5 size-6 shrink-0 text-primary" />
            <span>
              <span className="block font-medium">{PROVIDERS[id].name}</span>
              <span className="block text-sm text-muted">{available ? PROVIDERS[id].text : "Not set up on this server yet."}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function StorageSummary({ status, onSync, onReconnect }: { status: StorageStatus; onSync: () => void; onReconnect: () => void }) {
  const c = status.connection!;
  const pct = c.quotaUsed !== null && c.quotaTotal ? Math.min(100, (c.quotaUsed / c.quotaTotal) * 100) : null;
  return (
    <section aria-label="Storage" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-surface p-3 text-sm">
      <Icon name="cloud" className="size-5 text-primary" />
      <span>
        <span className="font-medium">{PROVIDERS[c.provider].name}</span> <span className="text-muted">· {c.accountEmail}</span>
      </span>
      {pct !== null && (
        <span className="flex items-center gap-2 text-muted">
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-raised">
            <span className={`block h-full ${pct > 90 ? "bg-danger" : "bg-primary"}`} style={{ width: `${pct}%` }} />
          </span>
          {formatSize(c.quotaUsed!)} of {formatSize(c.quotaTotal!)}
        </span>
      )}
      <span className="flex-1" />
      {c.status === "reconnect" ? (
        <Button onClick={onReconnect}>Reconnect</Button>
      ) : (
        <button type="button" onClick={onSync} className="rounded-lg px-2 py-1 text-primary hover:bg-surface-raised">
          Check files
        </button>
      )}
    </section>
  );
}

type Dialogs =
  | { kind: "folder"; folder?: Folder }
  | { kind: "rename"; file: StoredFile }
  | { kind: "move"; file: StoredFile }
  | { kind: "linked"; file: StoredFile; message: string }
  | { kind: "forever"; file: StoredFile }
  | undefined;

function FileBrowser({ status, onStatus, onReconnect, initialFileId }: { status: StorageStatus; onStatus: () => void; onReconnect: () => void; initialFileId?: string }) {
  const [view, setView] = useState<View>("all");
  const [folderId, setFolderId] = useState<string>();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [moduleFilter, setModuleFilter] = useState("");
  const [sort, setSort] = useState("date");
  const [data, setData] = useState<FileList>();
  const [groups, setGroups] = useState<Array<{ sha256: string; files: StoredFile[] }>>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [open, setOpen] = useState<StoredFile>();
  const [dialog, setDialog] = useState<Dialogs>();
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const reconnect = status.connection?.status === "reconnect";

  const query = useCallback(
    (cursor?: string) => {
      const params = new URLSearchParams({ view: view === "duplicates" ? "all" : view, sort });
      if (folderId) params.set("folderId", folderId);
      if (q.trim()) params.set("q", q.trim());
      if (category) params.set("category", category);
      if (moduleFilter) params.set("module", moduleFilter);
      if (cursor) params.set("cursor", cursor);
      return `/api/v1/files?${params}`;
    },
    [view, folderId, q, category, moduleFilter, sort],
  );

  const load = useCallback(async () => {
    try {
      if (view === "duplicates") setGroups((await api<{ groups: Array<{ sha256: string; files: StoredFile[] }> }>("/api/v1/files/duplicates")).groups);
      else setData(await api<FileList>(query()));
      setError(undefined);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [view, query]);

  useEffect(() => {
    const timer = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, q]);

  useEffect(() => {
    if (!initialFileId) return;
    let live = true;
    api<StoredFile>(`/api/v1/files/${initialFileId}`).then(
      (f) => live && setOpen(f),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [initialFileId]);

  const uploads = useUploads(() => {
    void load();
    onStatus();
  });
  const addFiles = (list: FileList_ | null) => {
    if (!list?.length) return;
    uploads.add(Array.from(list), { folderId: view === "all" ? (folderId ?? null) : null });
  };

  const more = async () => {
    if (!data?.nextCursor) return;
    const next = await api<FileList>(query(data.nextCursor));
    setData({ ...next, files: [...data.files, ...next.files], folders: data.folders, path: data.path });
  };

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setError(undefined);
    try {
      await fn();
      if (done) setNotice(done);
      await load();
      onStatus();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const trash = async (file: StoredFile, force = false) => {
    try {
      await api(`/api/v1/files/${file.id}${force ? "?force=1" : ""}`, { method: "DELETE" });
      setDialog(undefined);
      setNotice(`Moved ${file.name} to Trash.`);
      await load();
    } catch (e) {
      if (e instanceof ApiCallError && e.code === "file_linked") setDialog({ kind: "linked", file, message: e.message });
      else setError(messageOf(e));
    }
  };

  const sync = () =>
    act(async () => {
      const r = await api<{ checked: number; missing: number }>("/api/v1/storage/sync", { method: "POST" });
      setNotice(r.missing ? `${r.missing} file${r.missing === 1 ? " is" : "s are"} missing from your storage.` : `All ${r.checked} files are in place.`);
    });

  const browsing = view === "all" && !q.trim() && !category && !moduleFilter;
  const files = data?.files ?? [];

  return (
    <div
      className="relative flex flex-col gap-4"
      onDragOver={(e) => {
        if (reconnect || view === "trash" || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">My Files</h1>
        <Button variant="secondary" onClick={() => setDialog({ kind: "folder" })} disabled={view !== "all"}>
          <Icon name="folder" className="size-4" /> New folder
        </Button>
        <Button onClick={() => picker.current?.click()} disabled={reconnect}>
          <Icon name="upload" className="size-4" /> Upload
        </Button>
        <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden" aria-label="Choose files to upload" onChange={(e) => (addFiles(e.target.files), (e.target.value = ""))} />
      </div>

      <StorageSummary status={status} onSync={sync} onReconnect={onReconnect} />
      {reconnect && <Alert tone="error">Sarvix can no longer reach your storage. Reconnect the same account to keep using My Files.</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      {notice && (
        <Alert tone="success">
          <span className="flex items-center justify-between gap-2">
            {notice}
            <button type="button" onClick={() => setNotice(undefined)} aria-label="Dismiss" className="text-muted">
              ✕
            </button>
          </span>
        </Alert>
      )}
      <UploadList items={uploads.items} onRetry={uploads.retry} onDismiss={uploads.dismiss} />

      <nav aria-label="File views" className="flex gap-1 overflow-x-auto">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-current={view === v.id ? "page" : undefined}
            onClick={() => (setView(v.id), setFolderId(undefined))}
            className={`rounded-full px-3 py-1.5 text-sm whitespace-nowrap ${view === v.id ? "bg-primary text-on-primary" : "hover:bg-surface-raised"}`}
          >
            {v.label}
          </button>
        ))}
      </nav>

      {view !== "duplicates" && (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
          <Input type="search" aria-label="Search files" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select aria-label="Type" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All types</option>
            {FILE_CATEGORIES.map((c) => (
              <option key={c} value={c} className="capitalize">
                {c[0]!.toUpperCase() + c.slice(1)}
              </option>
            ))}
          </Select>
          <Select aria-label="Attached in" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
            <option value="">Any module</option>
            <option value="note">Notes</option>
            <option value="task">To-Do</option>
            <option value="event">Calendar</option>
          </Select>
          <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} disabled={view === "recent" || view === "trash"}>
            <option value="date">Newest first</option>
            <option value="name">Name</option>
            <option value="size">Largest first</option>
            <option value="type">Type</option>
          </Select>
        </div>
      )}

      {browsing && (
        <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-sm">
          <button type="button" onClick={() => setFolderId(undefined)} className="rounded px-1 font-medium hover:underline">
            My Files
          </button>
          {data?.path.map((p) => (
            <span key={p.id} className="flex items-center gap-1">
              <Icon name="chevronRight" className="size-3 text-muted" />
              <button type="button" onClick={() => setFolderId(p.id)} className="rounded px-1 hover:underline">
                {p.name}
              </button>
            </span>
          ))}
        </nav>
      )}

      {view === "duplicates" ? (
        <Duplicates groups={groups} onOpen={setOpen} onTrash={trash} />
      ) : (
        <>
          {view === "trash" && <p className="text-sm text-muted">Files in Trash are deleted for good after 30 days.</p>}
          <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-surface">
            {browsing &&
              data?.folders.map((folder) => (
                <li key={folder.id} className="flex items-center gap-3 px-3 py-2">
                  <button type="button" onClick={() => setFolderId(folder.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <Icon name="folder" className="size-8 shrink-0 text-primary" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{folder.name}</span>
                      <span className="text-xs text-muted">
                        {folder.fileCount} file{folder.fileCount === 1 ? "" : "s"}
                        {folder.module ? " · added automatically" : ""}
                      </span>
                    </span>
                  </button>
                  <Menu label={`Folder actions for ${folder.name}`}>
                    <MenuItem onClick={() => setDialog({ kind: "folder", folder })}>Rename</MenuItem>
                    <MenuItem onClick={() => act(() => api(`/api/v1/files/folders/${folder.id}`, { method: "DELETE" }), `Deleted folder ${folder.name}.`)}>Delete</MenuItem>
                  </Menu>
                </li>
              ))}
            {files.map((file) => (
              <FileRow
                key={file.id}
                file={file}
                view={view}
                onOpen={() => setOpen(file)}
                onRename={() => setDialog({ kind: "rename", file })}
                onMove={() => setDialog({ kind: "move", file })}
                onCopy={() => act(() => api(`/api/v1/files/${file.id}/copy`, { method: "POST" }), `Made a copy of ${file.name}.`)}
                onHide={() => act(() => api(`/api/v1/files/${file.id}`, { method: "PATCH", body: { hidden: !file.hidden } }), file.hidden ? `${file.name} is visible again.` : `Hid ${file.name}.`)}
                onTrash={() => trash(file)}
                onRestore={() => act(() => api(`/api/v1/files/${file.id}/restore`, { method: "POST" }), `Restored ${file.name}.`)}
                onForever={() => setDialog({ kind: "forever", file })}
              />
            ))}
          </ul>
          {data && !files.length && !(browsing && data.folders.length) && (
            <EmptyState>
              {view === "trash"
                ? "Trash is empty."
                : view === "hidden"
                  ? "No hidden files."
                  : !browsing
                    ? "No files match."
                    : `Nothing here yet. Upload files or drop them on this page. Accepted: documents, images, video, audio and ZIP.`}
            </EmptyState>
          )}
          {data?.nextCursor && (
            <Button variant="secondary" onClick={more} className="self-center">
              Show more
            </Button>
          )}
        </>
      )}

      {dragging && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/10 text-lg font-medium">
          Drop to upload
        </div>
      )}

      {open && <FileViewer file={open} onClose={() => setOpen(undefined)} />}
      <FolderDialog
        state={dialog?.kind === "folder" ? dialog : undefined}
        parentId={folderId ?? null}
        onClose={() => setDialog(undefined)}
        onDone={(msg) => (setDialog(undefined), setNotice(msg), void load())}
      />
      <RenameDialog file={dialog?.kind === "rename" ? dialog.file : undefined} onClose={() => setDialog(undefined)} onDone={() => (setDialog(undefined), void load())} />
      <MoveDialog file={dialog?.kind === "move" ? dialog.file : undefined} onClose={() => setDialog(undefined)} onDone={(msg) => (setDialog(undefined), setNotice(msg), void load())} />
      <Dialog open={dialog?.kind === "linked"} title="Delete an attached file?" onClose={() => setDialog(undefined)}>
        {dialog?.kind === "linked" && (
          <div className="flex flex-col gap-4">
            <p>{dialog.message}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDialog(undefined)}>
                Keep it
              </Button>
              <Button variant="danger" onClick={() => trash(dialog.file, true)}>
                Move to Trash
              </Button>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog open={dialog?.kind === "forever"} title="Delete for good?" onClose={() => setDialog(undefined)}>
        {dialog?.kind === "forever" && (
          <div className="flex flex-col gap-4">
            <p>
              <strong>{dialog.file.name}</strong> leaves Sarvix for good. The file goes to your {PROVIDERS[status.connection!.provider].name} trash, where your provider keeps it for a while.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDialog(undefined)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  const file = dialog.file;
                  setDialog(undefined);
                  void act(() => api(`/api/v1/files/${file.id}/permanent`, { method: "DELETE" }), `Deleted ${file.name} for good.`);
                }}
              >
                Delete for good
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

type FileList_ = globalThis.FileList;

export function FileIcon({ file, size = "size-10" }: { file: StoredFile; size?: string }) {
  if (isImage(file) && file.status === "ready") {
    // eslint-disable-next-line @next/next/no-img-element -- private, streamed thumbnail
    return <img src={contentUrl(file.id, "?thumb=1")} alt="" loading="lazy" className={`${size} shrink-0 rounded-lg bg-surface-raised object-cover`} />;
  }
  return (
    <span className={`${size} flex shrink-0 items-center justify-center rounded-lg bg-surface-raised text-muted`}>
      <Icon name={file.category === "image" ? "image" : "file"} className="size-5" />
    </span>
  );
}

function FileRow(props: {
  file: StoredFile;
  view: View;
  onOpen: () => void;
  onRename: () => void;
  onMove: () => void;
  onCopy: () => void;
  onHide: () => void;
  onTrash: () => void;
  onRestore: () => void;
  onForever: () => void;
}) {
  const { file, view } = props;
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <button type="button" onClick={props.onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <FileIcon file={file} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{file.name}</span>
          <span className="flex flex-wrap gap-x-2 text-xs text-muted">
            <span>{formatSize(file.size)}</span>
            <span>{new Date(view === "trash" && file.deletedAt ? file.deletedAt : file.createdAt).toLocaleDateString()}</span>
            {file.linkCount > 0 && (
              <span className="flex items-center gap-0.5">
                <Icon name="paperclip" className="size-3" /> {file.linkCount}
              </span>
            )}
            {file.status === "missing" && <span className="text-danger">Missing from storage</span>}
          </span>
        </span>
      </button>
      <Menu label={`Actions for ${file.name}`}>
        {view === "trash" ? (
          <>
            <MenuItem onClick={props.onRestore}>Restore</MenuItem>
            <MenuItem onClick={props.onForever} danger>
              Delete for good
            </MenuItem>
          </>
        ) : (
          <>
            <MenuItem onClick={props.onOpen}>Open</MenuItem>
            <a href={contentUrl(file.id, "?download=1")} className="block rounded-lg px-3 py-2 hover:bg-surface-raised">
              Download
            </a>
            <MenuItem onClick={props.onRename}>Rename</MenuItem>
            <MenuItem onClick={props.onMove}>Move</MenuItem>
            <MenuItem onClick={props.onCopy}>Make a copy</MenuItem>
            <MenuItem onClick={props.onHide}>{file.hidden ? "Show again" : "Hide"}</MenuItem>
            <MenuItem onClick={props.onTrash} danger>
              Move to Trash
            </MenuItem>
          </>
        )}
      </Menu>
    </li>
  );
}

function Menu({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  return (
    <details ref={ref} className="relative">
      <summary aria-label={label} className="flex size-9 cursor-pointer list-none items-center justify-center rounded-lg text-lg text-muted hover:bg-surface-raised [&::-webkit-details-marker]:hidden">
        ⋯
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-48 rounded-xl border border-border bg-surface p-1 text-sm shadow-lg" onClick={() => ref.current && (ref.current.open = false)}>
        {children}
      </div>
    </details>
  );
}

function MenuItem({ onClick, danger, children }: { onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-raised ${danger ? "text-danger" : ""}`}>
      {children}
    </button>
  );
}

function Duplicates({ groups, onOpen, onTrash }: { groups?: Array<{ sha256: string; files: StoredFile[] }>; onOpen: (f: StoredFile) => void; onTrash: (f: StoredFile) => void }) {
  if (!groups) return <p className="text-muted">Loading…</p>;
  if (!groups.length) return <EmptyState>No duplicate files. Sarvix reuses identical files when you upload them again.</EmptyState>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">These files have identical content. Keep the one you need; files attached to other items warn you before they go.</p>
      {groups.map((g) => (
        <ul key={g.sha256} className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-surface">
          {g.files.map((file) => (
            <li key={file.id} className="flex items-center gap-3 px-3 py-2">
              <button type="button" onClick={() => onOpen(file)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <FileIcon file={file} />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{file.name}</span>
                  <span className="text-xs text-muted">
                    {formatSize(file.size)} · {new Date(file.createdAt).toLocaleDateString()}
                    {file.linkCount ? ` · attached to ${file.linkCount}` : ""}
                  </span>
                </span>
              </button>
              <Button variant="ghost" onClick={() => onTrash(file)}>
                Move to Trash
              </Button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

function FolderDialog({ state, parentId, onClose, onDone }: { state?: { folder?: Folder }; parentId: string | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [shown, setShown] = useState<typeof state>();
  if (state !== shown) {
    setShown(state);
    setName(state?.folder?.name ?? "");
    setError(undefined);
  }
  const save = async () => {
    try {
      if (state?.folder) await api(`/api/v1/files/folders/${state.folder.id}`, { method: "PATCH", body: { name } });
      else await api("/api/v1/files/folders", { method: "POST", body: { name, parentId } });
      onDone(state?.folder ? "Folder renamed." : `Created folder ${name.trim()}.`);
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <Dialog open={state !== undefined} title={state?.folder ? "Rename folder" : "New folder"} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), void save())}>
        <Field label="Name" error={error}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required autoFocus />
        </Field>
        <Button type="submit" disabled={!name.trim()}>
          Save
        </Button>
      </form>
    </Dialog>
  );
}

function RenameDialog({ file, onClose, onDone }: { file?: StoredFile; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [shown, setShown] = useState<StoredFile>();
  if (file !== shown) {
    setShown(file);
    setName(file?.name ?? "");
    setError(undefined);
  }
  const save = async () => {
    try {
      await api(`/api/v1/files/${file!.id}`, { method: "PATCH", body: { name } });
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <Dialog open={file !== undefined} title="Rename file" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), void save())}>
        <Field label="Name" hint="Links from notes and tasks keep working." error={error}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required autoFocus />
        </Field>
        <Button type="submit" disabled={!name.trim()}>
          Rename
        </Button>
      </form>
    </Dialog>
  );
}

function MoveDialog({ file, onClose, onDone }: { file?: StoredFile; onClose: () => void; onDone: (msg: string) => void }) {
  const [folders, setFolders] = useState<Folder[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!file) return;
    let live = true;
    api<{ folders: Folder[] }>("/api/v1/files/folders").then(
      (r) => live && setFolders(r.folders),
      (e) => live && setError(messageOf(e)),
    );
    return () => {
      live = false;
    };
  }, [file]);
  const byParent = (parentId: string | null, depth: number): Array<{ folder: Folder; depth: number }> =>
    (folders ?? []).filter((f) => f.parentId === parentId).flatMap((f) => [{ folder: f, depth }, ...byParent(f.id, depth + 1)]);
  const move = async (folderId: string | null, label: string) => {
    try {
      await api(`/api/v1/files/${file!.id}`, { method: "PATCH", body: { folderId } });
      onDone(`Moved ${file!.name} to ${label}.`);
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <Dialog open={file !== undefined} title={`Move ${file?.name ?? ""}`} onClose={onClose}>
      {error && <Alert tone="error">{error}</Alert>}
      <ul className="flex flex-col">
        <li>
          <button type="button" disabled={file?.folderId === null} onClick={() => move(null, "My Files")} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-surface-raised disabled:opacity-50">
            <Icon name="folder" className="size-5 text-primary" /> My Files (top level)
          </button>
        </li>
        {byParent(null, 1).map(({ folder, depth }) => (
          <li key={folder.id}>
            <button
              type="button"
              disabled={file?.folderId === folder.id}
              onClick={() => move(folder.id, folder.name)}
              style={{ paddingLeft: `${depth * 1.25 + 0.5}rem` }}
              className="flex w-full items-center gap-2 rounded-lg py-2 pr-2 text-left hover:bg-surface-raised disabled:opacity-50"
            >
              <Icon name="folder" className="size-5 text-primary" /> {folder.name}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
