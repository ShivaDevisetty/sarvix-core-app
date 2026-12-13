"use client";

import type { LinkModule } from "@/contract/files";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Alert, Button } from "@/components/ui";
import type { FileDetails, StoredFile } from "@/contract/files";
import { api, messageOf } from "@/lib/api-client";
import { viewerFor } from "../types";
import { contentUrl, formatSize } from "./upload";

const MODULE_LABEL: Record<LinkModule, string> = {
  note: "Note",
  task: "Task",
  event: "Event",
  vault: "Vault",
  id: "My IDs",
  workout: "Workout",
  food_entry: "Meal",
  body_entry: "Body",
  health_report: "Health report",
  trip: "Trip",
  milestone: "Milestone",
  transaction: "Transaction",
  bill: "Bill",
  debt: "Debt",
  asset: "Asset",
};
const PROVIDER_LABEL = { google: "Google Drive", onedrive: "OneDrive", dev: "Development storage" } as const;

/** Full-screen, read-only preview of a file with its details. */
export function FileViewer({ file, onClose }: { file: StoredFile; onClose: () => void }) {
  const [details, setDetails] = useState<FileDetails>();
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    let live = true;
    api<FileDetails>(`/api/v1/files/${file.id}`).then(
      (d) => live && setDetails(d),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [file.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const kind = file.status === "missing" ? "missing" : viewerFor(file.name, file.category);
  return (
    <div role="dialog" aria-modal="true" aria-label={file.name} className="fixed inset-0 z-50 flex flex-col bg-background">
      <header className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2">
        <button type="button" onClick={onClose} aria-label="Close preview" className="rounded-lg p-2 hover:bg-surface-raised">
          <Icon name="close" className="size-5" />
        </button>
        <h2 className="min-w-0 flex-1 truncate font-medium">{file.name}</h2>
        <button type="button" onClick={() => setShowDetails((v) => !v)} aria-pressed={showDetails} className="rounded-lg px-3 py-2 text-sm hover:bg-surface-raised">
          Details
        </button>
        <a href={contentUrl(file.id, "?download=1")} className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm hover:bg-surface-raised">
          <Icon name="download" className="size-4" /> Download
        </a>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">
          {kind === "pdf" && <PdfView url={contentUrl(file.id)} />}
          {kind === "image" && <ImageView file={file} />}
          {kind === "text" && <TextView file={file} />}
          {kind === "video" && (
            <div className="flex h-full items-center justify-center bg-black">
              <video src={contentUrl(file.id)} controls className="max-h-full max-w-full" />
            </div>
          )}
          {kind === "audio" && (
            <div className="flex h-full items-center justify-center p-6">
              <audio src={contentUrl(file.id)} controls className="w-full max-w-lg" />
            </div>
          )}
          {(kind === "none" || kind === "missing") && (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <Icon name="file" className="size-12 text-muted" />
              <p className="text-muted">
                {kind === "missing"
                  ? "This file was removed from your storage outside Sarvix. Restore it there, then use Check files."
                  : "Sarvix can't preview this type of file yet. Download it to open it in another app."}
              </p>
              {kind === "none" && (
                <a href={contentUrl(file.id, "?download=1")} className="rounded-xl bg-primary px-4 py-2 font-medium text-on-primary">
                  Download
                </a>
              )}
            </div>
          )}
        </div>
        {showDetails && (
          <aside aria-label="File details" className="w-80 shrink-0 overflow-y-auto border-l border-border bg-surface p-4 text-sm max-md:absolute max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:max-h-[60dvh] max-md:w-auto max-md:border-l-0 max-md:border-t">
            <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2">
              <dt className="text-muted">Type</dt>
              <dd className="capitalize">{file.category}</dd>
              <dt className="text-muted">Size</dt>
              <dd>{formatSize(file.size)}</dd>
              <dt className="text-muted">Uploaded</dt>
              <dd>{new Date(file.createdAt).toLocaleString()}</dd>
              <dt className="text-muted">Folder</dt>
              <dd>{details ? (details.folderPath.map((f) => f.name).join(" / ") || "My Files") : "…"}</dd>
              <dt className="text-muted">Stored in</dt>
              <dd>{details ? PROVIDER_LABEL[details.provider] : "…"}</dd>
            </dl>
            <h3 className="mt-5 mb-2 font-medium">Attached to</h3>
            {details?.links.length ? (
              <ul className="flex flex-col gap-1">
                {details.links.map((l) => (
                  <li key={`${l.module}:${l.recordId}`}>
                    <Link href={l.href} className="flex items-center gap-2 rounded-lg p-2 hover:bg-surface-raised">
                      <span className="text-xs text-muted">{MODULE_LABEL[l.module]}</span>
                      <span className="truncate">{l.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">Not attached to anything.</p>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function ImageView({ file }: { file: StoredFile }) {
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-muted">
        This browser can&apos;t show {file.name.split(".").pop()?.toUpperCase()} images. Download it to view it.
      </div>
    );
  }
  return (
    <div className="relative flex h-full flex-col">
      <div className="flex-1 overflow-auto bg-surface-raised" onDoubleClick={() => setZoom((z) => (z === 1 ? 2 : 1))}>
        {/* eslint-disable-next-line @next/next/no-img-element -- streamed, private content */}
        <img
          src={contentUrl(file.id)}
          alt={file.name}
          onError={() => setFailed(true)}
          style={{ width: zoom === 1 ? undefined : `${zoom * 100}%` }}
          className={zoom === 1 ? "mx-auto h-full w-auto max-w-full object-contain" : "max-w-none"}
        />
      </div>
      <ZoomBar zoom={zoom} setZoom={setZoom} />
    </div>
  );
}

function ZoomBar({ zoom, setZoom, children }: { zoom: number; setZoom: (z: number) => void; children?: React.ReactNode }) {
  const step = (dir: number) => setZoom(Math.min(4, Math.max(0.5, Math.round((zoom + dir * 0.25) * 100) / 100)));
  return (
    <div className="flex items-center justify-center gap-2 border-t border-border bg-surface p-2 text-sm">
      {children}
      <Button variant="secondary" onClick={() => step(-1)} aria-label="Zoom out">
        −
      </Button>
      <span className="w-14 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
      <Button variant="secondary" onClick={() => step(1)} aria-label="Zoom in">
        +
      </Button>
      <Button variant="ghost" onClick={() => setZoom(1)}>
        Fit
      </Button>
    </div>
  );
}

const TEXT_LIMIT = 1024 * 1024;

function TextView({ file }: { file: StoredFile }) {
  const [text, setText] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    fetch(contentUrl(file.id), { headers: { range: `bytes=0-${TEXT_LIMIT - 1}` } })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error("Could not load the file."))))
      .then(
        (t) => live && setText(t),
        (e) => live && setError(messageOf(e)),
      );
    return () => {
      live = false;
    };
  }, [file.id]);
  if (error) return <div className="p-6"><Alert tone="error">{error}</Alert></div>;
  if (text === undefined) return <p className="p-6 text-muted">Loading…</p>;
  const truncated = file.size > TEXT_LIMIT;
  if (file.name.toLowerCase().endsWith(".csv")) {
    const rows = text.split(/\r?\n/).filter(Boolean).slice(0, 2000).map(parseCsvLine);
    return (
      <div className="p-4">
        {truncated && <p className="mb-2 text-sm text-muted">Showing the first 1 MB.</p>}
        <table className="border-collapse text-sm">
          <tbody>
            {rows.map((cells, i) => (
              <tr key={i} className={i === 0 ? "bg-surface-raised font-medium" : ""}>
                {cells.map((c, j) => (
                  <td key={j} className="border border-border px-2 py-1 whitespace-nowrap">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="p-4">
      {truncated && <p className="mb-2 text-sm text-muted">Showing the first 1 MB.</p>}
      <pre className="font-mono text-sm break-words whitespace-pre-wrap">{text}</pre>
    </div>
  );
}

export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      cells.push(cell);
      cell = "";
    } else cell += c;
  }
  cells.push(cell);
  return cells;
}

type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;

/** PDF pages drawn with pdf.js: no scripts in the document ever run. */
/** Renders a PDF with pdf.js from any URL (My Files content, or a decrypted blob: URL). */
export function PdfView({ url }: { url: string }) {
  const [doc, setDoc] = useState<PdfDoc>();
  const [error, setError] = useState<string>();
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    let task: { destroy(): Promise<void> } | undefined;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const loading = pdfjs.getDocument({ url, withCredentials: true, enableXfa: false });
      task = loading;
      const loaded = await loading.promise;
      if (live) setDoc(loaded);
    })().catch((e) => live && setError(e?.name === "PasswordException" ? "This PDF is password protected. Download it to open it." : "Could not open this PDF."));
    return () => {
      live = false;
      void task?.destroy();
    };
  }, [url]);

  useEffect(() => {
    if (!doc || !canvas.current || !box.current) return;
    let task: { cancel(): void; promise: Promise<void> } | undefined;
    let live = true;
    doc.getPage(page).then((p) => {
      if (!live || !canvas.current || !box.current) return;
      const base = p.getViewport({ scale: 1 });
      const fit = Math.max(0.2, (box.current.clientWidth - 32) / base.width);
      const ratio = window.devicePixelRatio || 1;
      const viewport = p.getViewport({ scale: fit * zoom * ratio });
      const el = canvas.current;
      el.width = viewport.width;
      el.height = viewport.height;
      el.style.width = `${viewport.width / ratio}px`;
      el.style.height = `${viewport.height / ratio}px`;
      task = p.render({ canvas: el, viewport });
      task.promise.catch(() => undefined);
    });
    return () => {
      live = false;
      task?.cancel();
    };
  }, [doc, page, zoom]);

  if (error) return <div className="p-6"><Alert tone="error">{error}</Alert></div>;
  return (
    <div className="flex h-full flex-col">
      <div ref={box} className="flex-1 overflow-auto bg-surface-raised p-4">
        {!doc && <p className="text-muted">Loading…</p>}
        <canvas ref={canvas} aria-label={`Page ${page}`} className="mx-auto bg-white shadow" />
      </div>
      {doc && (
        <ZoomBar zoom={zoom} setZoom={setZoom}>
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">
            ‹
          </Button>
          <label className="flex items-center gap-1">
            <span className="sr-only">Page</span>
            <input
              type="number"
              min={1}
              max={doc.numPages}
              value={page}
              onChange={(e) => setPage(Math.min(doc.numPages, Math.max(1, Number(e.target.value) || 1)))}
              className="w-14 rounded-lg border border-border bg-background px-2 py-1 text-center"
            />
            <span className="text-muted">/ {doc.numPages}</span>
          </label>
          <Button variant="secondary" disabled={page >= doc.numPages} onClick={() => setPage(page + 1)} aria-label="Next page">
            ›
          </Button>
          <span className="mx-2 h-5 w-px bg-border" />
        </ZoomBar>
      )}
    </div>
  );
}
