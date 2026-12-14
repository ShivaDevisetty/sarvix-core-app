"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Chip, Dialog, Input } from "@/components/ui";
import type { StoredFile } from "@/contract/files";
import { api, messageOf } from "@/lib/api-client";
import { formatSize } from "@/modules/files/ui/upload";
import { FileViewer } from "@/modules/files/ui/viewer";
import { decryptAttachment, deleteAttachmentFile, encryptAndUpload } from "@/modules/vault/attachments";
import type { AttachmentRef } from "@/modules/vault/items";
import { vaultStatus } from "@/modules/vault/session";
import { AttachButtons, DecryptedPreview } from "@/modules/vault/ui/item-detail";
import { PlainValue, SecretValue } from "@/modules/vault/ui/secret-field";
import { useViewPassword } from "@/modules/vault/ui/view-prompt";
import { revealDoc, updateDocMeta, updateDocSecret, type DocRow } from "../ops";
import { templateFor, typeLabel } from "../templates";
import { daysBetween, expiryState, type DocSecret } from "../types";
import { STATE_CHIP } from "./chips";

const HIDE_AFTER_MS = 20_000;

export function DocDetail({
  doc,
  docs,
  onEdit,
  onRenew,
  onOpen,
  onChanged,
  onRemoved,
}: {
  doc: DocRow;
  docs: DocRow[];
  onEdit: () => void;
  onRenew: () => void;
  onOpen: (id: string) => void;
  onChanged: () => void;
  onRemoved: () => void;
}) {
  const askView = useViewPassword();
  const [secret, setSecret] = useState<DocSecret | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<{ ref: AttachmentRef; url: string } | null>(null);
  const [linked, setLinked] = useState<StoredFile[]>([]);
  const [openFile, setOpenFile] = useState<StoredFile>();
  const [picking, setPicking] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [now] = useState(() => new Date().toISOString().slice(0, 10));
  const template = templateFor(doc.type, doc.country);
  const st = expiryState(doc, vaultStatus()?.settings.idWarningDays ?? 90, now);

  useEffect(() => () => clearTimeout(hideTimer.current), []);
  useEffect(() => () => {
    if (viewer) URL.revokeObjectURL(viewer.url);
  }, [viewer]);

  const loadLinked = () =>
    api<{ files: StoredFile[] }>(`/api/v1/files/attachments?module=id&recordId=${doc.id}`)
      .then((r) => setLinked(r.files.filter((f) => !f.name.endsWith(".sxv"))))
      .catch(() => setLinked([]));
  useEffect(() => {
    void loadLinked();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  const show = (s: DocSecret) => {
    setSecret(s);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setSecret(null), HIDE_AFTER_MS);
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const reveal = () => askView("Enter your view password to see this document's number and details.", (pw) => revealDoc(doc.id, pw)).then((s) => s && show(s));

  const changeSecret = (reason: string, change: (s: DocSecret, pw: string) => Promise<DocSecret>, after?: (s: DocSecret) => Promise<void>) =>
    askView(reason, async (pw) => {
      const current = await revealDoc(doc.id, pw);
      const next = await change(current, pw);
      await updateDocSecret(pw, doc, next, doc.browse);
      await after?.(current);
      show(next);
      onChanged();
      return true;
    }).catch((e) => setError(messageOf(e)));

  const attach = (file: File) =>
    changeSecret(`Enter your view password to encrypt and attach "${file.name}".`, async (s) => ({ ...s, attachments: [...s.attachments, await encryptAndUpload("id", doc.id, file)] }));

  const removeAttachment = (ref: AttachmentRef) =>
    changeSecret(
      `Enter your view password to delete "${ref.name}".`,
      async (s) => ({ ...s, attachments: s.attachments.filter((a) => a.id !== ref.id) }),
      () => deleteAttachmentFile(ref),
    );

  /** A file already in My Files: encrypt a copy (and trash the original), or link it unencrypted. */
  const fromMyFiles = async (file: StoredFile, mode: "encrypt" | "link") => {
    setPicking(false);
    if (mode === "link") return run(async () => (await api("/api/v1/files/attachments", { method: "POST", body: { fileId: file.id, module: "id", recordId: doc.id } }), loadLinked()));
    await changeSecret(
      `Enter your view password to encrypt a copy of "${file.name}". The original goes to the My Files Trash.`,
      async (s) => {
        const res = await fetch(`/api/v1/files/${file.id}/content`, { credentials: "same-origin" });
        if (!res.ok) throw new Error("Could not read the file from your storage");
        const copy = new File([await res.blob()], file.name, { type: file.mimeType });
        return { ...s, attachments: [...s.attachments, await encryptAndUpload("id", doc.id, copy)] };
      },
      async () => {
        await api(`/api/v1/files/${file.id}`, { method: "DELETE" }).catch(() => undefined);
      },
    );
  };

  const openAttachment = (ref: AttachmentRef, download = false) =>
    run(async () => {
      const url = URL.createObjectURL(await decryptAttachment(ref));
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = ref.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } else setViewer({ ref, url });
    });

  const setStatus = (status: "active" | "renewal_pending" | "archived") => run(async () => (await updateDocMeta(doc, { status }), onChanged()));
  const remove = () =>
    run(async () => {
      if (doc.deletedAt && !confirm("Delete this document for good? Its encrypted attachments are deleted too. This cannot be undone.")) return;
      await api(`/api/v1/ids/${doc.id}`, { method: "DELETE" });
      onRemoved();
    });
  const restore = () => run(async () => (await api(`/api/v1/ids/${doc.id}/restore`, { method: "POST" }), onChanged()));

  const replaces = docs.find((d) => d.id === doc.replacesId);
  const replacedBy = docs.find((d) => d.replacesId === doc.id);
  const related = docs.filter((d) => doc.relatedIds.includes(d.id) || d.relatedIds.includes(doc.id));
  const days = doc.expiryDate ? daysBetween(now, doc.expiryDate) : null;

  return (
    <article className="flex flex-col gap-4 card p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">
            {typeLabel(doc.type)} · {doc.country}
          </p>
          <h2 className="truncate text-xl font-semibold">{doc.label}</h2>
          <div className="mt-1 flex flex-wrap gap-1">
            <span className={`rounded-full px-2 text-xs ${STATE_CHIP[st].className}`}>{STATE_CHIP[st].label}</span>
            {doc.status !== "active" && <Chip>{doc.status.replace("_", " ")}</Chip>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!doc.deletedAt && doc.status !== "renewed" && (
            <>
              <Button variant="secondary" onClick={onEdit}>
                Edit
              </Button>
              <Button variant="secondary" onClick={onRenew}>
                Renew
              </Button>
            </>
          )}
          {doc.deletedAt ? (
            <Button variant="secondary" onClick={restore}>
              Restore
            </Button>
          ) : null}
          <Button variant="danger" onClick={remove} disabled={busy}>
            {doc.deletedAt ? "Delete for good" : "Delete"}
          </Button>
        </div>
      </header>

      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid gap-3 sm:grid-cols-2">
        {doc.browse.holder && <PlainValue label="Holder" value={doc.browse.holder} />}
        {doc.browse.member && <PlainValue label="Family member" value={doc.browse.member} />}
        {doc.browse.authority && <PlainValue label="Issuing authority" value={doc.browse.authority} />}
        {doc.browse.numberHint && <PlainValue label={template.number} value={doc.browse.numberHint} />}
        {doc.issueDate && <PlainValue label="Issued" value={doc.issueDate} />}
        {doc.lifetime ? (
          <PlainValue label="Expires" value="Does not expire" />
        ) : (
          doc.expiryDate && <PlainValue label="Expires" value={`${doc.expiryDate}${days !== null ? (days >= 0 ? ` (in ${days} days)` : ` (${-days} days ago)`) : ""}`} />
        )}
        {template.fields
          .filter((f) => !f.secret && doc.browse.info[f.key])
          .map((f) => (
            <PlainValue key={f.key} label={f.label} value={doc.browse.info[f.key]} />
          ))}
      </div>

      {!doc.lifetime && doc.expiryDate && doc.reminderDays.length > 0 && (
        <p className="text-xs text-muted">
          Calendar reminders {doc.reminderDays.sort((a, b) => b - a).map((d) => `${d} day${d > 1 ? "s" : ""}`).join(", ")} before it expires.
        </p>
      )}

      {!doc.deletedAt && doc.status !== "renewed" && (
        <div className="flex flex-wrap gap-2 text-sm">
          {doc.status === "renewal_pending" ? (
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => setStatus("active")}>
              Renewal no longer pending
            </button>
          ) : (
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => setStatus("renewal_pending")}>
              Mark renewal in progress
            </button>
          )}
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => setStatus(doc.status === "archived" ? "active" : "archived")}>
            {doc.status === "archived" ? "Unarchive" : "Archive"}
          </button>
        </div>
      )}

      {(replaces || replacedBy || related.length > 0) && (
        <section className="flex flex-col gap-1 text-sm">
          {replacedBy && (
            <p>
              Renewed by{" "}
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => onOpen(replacedBy.id)}>
                {replacedBy.label} (expires {replacedBy.expiryDate ?? "—"})
              </button>
            </p>
          )}
          {replaces && (
            <p>
              Replaces{" "}
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => onOpen(replaces.id)}>
                {replaces.label} (expired {replaces.expiryDate ?? "—"})
              </button>
            </p>
          )}
          {related.length > 0 && (
            <p>
              Related:{" "}
              {related.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ", "}
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => onOpen(r.id)}>
                    {r.label}
                  </button>
                </span>
              ))}
            </p>
          )}
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">Protected details</h3>
          {secret ? (
            <Button variant="ghost" onClick={() => setSecret(null)}>
              Hide
            </Button>
          ) : (
            <Button onClick={reveal}>Reveal</Button>
          )}
        </div>
        {!secret && <p className="text-sm text-muted">The full number, confidential fields, notes and scans need your view password.</p>}
        {secret && (
          <div className="flex flex-col gap-3">
            {secret.number && <SecretValue label={template.number} value={secret.number} recordId={doc.id} />}
            {template.fields
              .filter((f) => f.secret && secret.secrets[f.key])
              .map((f) => (
                <SecretValue key={f.key} label={f.label} value={secret.secrets[f.key]} recordId={doc.id} />
              ))}
            {secret.custom.map((c, i) =>
              c.secret ? <SecretValue key={i} label={c.label} value={c.value} recordId={doc.id} /> : <PlainValue key={i} label={c.label} value={c.value} />,
            )}
            {secret.notes && <p className="whitespace-pre-wrap rounded-lg bg-surface-raised px-3 py-2 text-sm">{secret.notes}</p>}
            <div className="flex flex-col gap-2">
              <span className="text-xs text-muted">Encrypted scans and files</span>
              {secret.attachments.length === 0 && <span className="text-sm text-muted">None.</span>}
              {secret.attachments.map((a) => (
                <div key={a.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    🔒 {a.name} <span className="text-xs text-muted">{formatSize(a.size)}</span>
                  </span>
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => openAttachment(a)}>
                    Open
                  </button>
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => openAttachment(a, true)}>
                    Download
                  </button>
                  <button type="button" className="text-danger underline" onClick={() => removeAttachment(a)}>
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        {!doc.deletedAt && (
          <div className="flex flex-wrap gap-2">
            <AttachButtons onFile={attach} disabled={busy} />
            <Button variant="secondary" onClick={() => setPicking(true)} disabled={busy}>
              From My Files
            </Button>
          </div>
        )}
        {linked.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Linked from My Files (not encrypted)</span>
            {linked.map((f) => (
              <div key={f.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">⚠ {f.name}</span>
                <button type="button" className="font-medium text-primary hover:underline" onClick={() => setOpenFile(f)}>
                  Open
                </button>
                <button
                  type="button"
                  className="font-medium text-primary hover:underline"
                  onClick={() => run(async () => (await api("/api/v1/files/attachments", { method: "DELETE", body: { fileId: f.id, module: "id", recordId: doc.id } }), loadLinked()))}
                >
                  Unlink
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <Dialog open={viewer !== null} title={viewer?.ref.name ?? ""} onClose={() => setViewer(null)}>
        {viewer && <DecryptedPreview mime={viewer.ref.mime} url={viewer.url} />}
      </Dialog>
      {openFile && <FileViewer file={openFile} onClose={() => setOpenFile(undefined)} />}
      <MyFilesPicker open={picking} onClose={() => setPicking(false)} onPick={fromMyFiles} />
    </article>
  );
}

function MyFilesPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (f: StoredFile, mode: "encrypt" | "link") => void }) {
  const [q, setQ] = useState("");
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [chosen, setChosen] = useState<StoredFile>();
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      void api<{ files: StoredFile[] }>(`/api/v1/files?view=all${q ? `&q=${encodeURIComponent(q)}` : ""}`)
        .then((r) => setFiles(r.files))
        .catch(() => setFiles([]));
    }, 250);
    return () => clearTimeout(t);
  }, [open, q]);
  return (
    <Dialog open={open} title="Choose from My Files" onClose={() => (setChosen(undefined), onClose())}>
      {chosen ? (
        <div className="flex flex-col gap-3 text-sm">
          <p>
            <strong>{chosen.name}</strong>
          </p>
          <Button onClick={() => (setChosen(undefined), onPick(chosen, "encrypt"))}>Encrypt a copy and move the original to Trash (recommended)</Button>
          <Button variant="secondary" onClick={() => (setChosen(undefined), onPick(chosen, "link"))}>
            Link it as it is (stays readable in My Files, not encrypted)
          </Button>
          <Button variant="ghost" onClick={() => setChosen(undefined)}>
            Back
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Input type="search" placeholder="Search My Files" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="max-h-80 overflow-y-auto">
            {files.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => setChosen(f)} className="flex w-full justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-raised">
                  <span className="truncate">{f.name}</span>
                  <span className="shrink-0 text-xs text-muted">{formatSize(f.size)}</span>
                </button>
              </li>
            ))}
            {files.length === 0 && <li className="p-2 text-sm text-muted">No files.</li>}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
