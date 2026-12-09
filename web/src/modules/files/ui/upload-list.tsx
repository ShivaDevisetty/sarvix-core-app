"use client";

import { Icon } from "@/components/icons";
import type { UploadItem } from "./use-uploads";

/** Progress and outcome for each file in an upload queue. */
export function UploadList({ items, onRetry, onDismiss }: { items: UploadItem[]; onRetry: (key: string) => void; onDismiss: (key: string) => void }) {
  if (!items.length) return null;
  return (
    <ul aria-label="Uploads" className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-2 text-sm">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-2 rounded-lg px-2 py-1">
          <Icon name={item.state === "failed" ? "close" : item.state === "uploading" ? "upload" : "check"} className={`size-4 shrink-0 ${item.state === "failed" ? "text-danger" : item.state === "uploading" ? "text-muted" : "text-success"}`} />
          <div className="min-w-0 flex-1">
            <p className="truncate">{item.name}</p>
            {item.state === "uploading" && (
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-raised" role="progressbar" aria-valuenow={Math.round(item.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${item.name}`}>
                <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.max(3, item.progress * 100)}%` }} />
              </div>
            )}
            {item.state === "duplicate" && <p className="text-xs text-muted">Already in My Files, so the existing copy is used.</p>}
            {item.state === "failed" && <p className="text-xs text-danger">{item.error}</p>}
          </div>
          {item.state === "failed" && !item.error?.includes("does not accept") && (
            <button type="button" onClick={() => onRetry(item.key)} className="rounded-lg px-2 py-1 text-primary hover:bg-surface-raised">
              Retry
            </button>
          )}
          {item.state !== "uploading" && (
            <button type="button" onClick={() => onDismiss(item.key)} aria-label={`Dismiss ${item.name}`} className="rounded-lg p-1 text-muted hover:bg-surface-raised">
              <Icon name="close" className="size-4" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
