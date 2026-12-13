"use client";

import { useState } from "react";
import { copySecret } from "../session";

/** A revealed secret: hidden by default, shown on request, copied with clipboard clearing. */
export function SecretValue({ label, value, multiline, recordId }: { label: string; value: string; multiline?: boolean; recordId?: string }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState<string>();
  const copy = async () => {
    const seconds = await copySecret(value, recordId);
    setCopied(`Copied. Cleared from the clipboard in ${seconds} s.`);
    setTimeout(() => setCopied(undefined), 4000);
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <div className="flex items-start gap-2">
        <code
          className={`min-w-0 flex-1 rounded-lg bg-surface-raised px-3 py-2 font-mono text-sm ${multiline && shown ? "whitespace-pre-wrap break-all" : "truncate"}`}
          aria-label={shown ? label : `${label} (hidden)`}
        >
          {shown ? value : "•".repeat(Math.min(16, Math.max(8, value.length)))}
        </code>
        <button type="button" onClick={() => setShown(!shown)} className="rounded-lg border border-border px-2 py-1.5 text-xs hover:bg-surface-raised">
          {shown ? "Hide" : "Show"}
        </button>
        <button type="button" onClick={copy} className="rounded-lg border border-border px-2 py-1.5 text-xs hover:bg-surface-raised">
          Copy
        </button>
      </div>
      {copied && <span className="text-xs text-muted" role="status">{copied}</span>}
    </div>
  );
}

export function PlainValue({ label, value, href }: { label: string; value: string; href?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <div className="flex items-center gap-2">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm text-primary underline">
            {value}
          </a>
        ) : (
          <span className="min-w-0 flex-1 truncate text-sm">{value}</span>
        )}
        <button type="button" onClick={() => navigator.clipboard.writeText(value)} className="rounded-lg border border-border px-2 py-1.5 text-xs hover:bg-surface-raised">
          Copy
        </button>
      </div>
    </div>
  );
}
