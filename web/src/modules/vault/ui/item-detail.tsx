"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Chip, Dialog } from "@/components/ui";
import type { VaultItem } from "@/contract/vault";
import { api, messageOf } from "@/lib/api-client";
import { formatSize } from "@/modules/files/ui/upload";
import { PdfView } from "@/modules/files/ui/viewer";
import { decryptAttachment, deleteAttachmentFile, encryptAndUpload } from "../attachments";
import { CATEGORY_TEMPLATES, hostOf, type AttachmentRef, type ItemSecret } from "../items";
import { revealItemSecret, updateItem, updateItemSecret } from "../ops";
import { copySecret } from "../session";
import { estimateStrength } from "../strength";
import { PlainValue, SecretValue } from "./secret-field";
import type { Collection, Row } from "./use-vault-data";
import { useViewPassword } from "./view-prompt";

const HIDE_AFTER_MS = 20_000;

export function ItemDetail({
  row,
  collections,
  onEdit,
  onChanged,
  onRemoved,
}: {
  row: Row;
  collections: Collection[];
  onEdit: () => void;
  onChanged: (item: VaultItem) => void;
  onRemoved: () => void;
}) {
  const askView = useViewPassword();
  const [secret, setSecret] = useState<ItemSecret | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<{ ref: AttachmentRef; url: string } | null>(null);
  const [now] = useState(() => Date.now());
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const template = CATEGORY_TEMPLATES[row.category];
  const today = new Date().toISOString().slice(0, 10);

  // Revealed secrets never outlive the screen (spec: Secret display protection).
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  useEffect(() => () => {
    if (viewer) URL.revokeObjectURL(viewer.url);
  }, [viewer]);

  const showSecret = (s: ItemSecret) => {
    setSecret(s);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setSecret(null), HIDE_AFTER_MS);
  };

  const run = async (fn: () => Promise<void>) => {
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

  const reveal = () => askView("Enter your view password to see this item's secrets.", (pw) => revealItemSecret(row.id, pw)).then((s) => s && showSecret(s));

  const copyPassword = () =>
    askView("Enter your view password to copy the password.", async (pw) => {
      const s = await revealItemSecret(row.id, pw);
      if (s.password) await copySecret(s.password, row.id);
      return true;
    });

  const meta = (patch: Parameters<typeof updateItem>[1]) => run(async () => onChanged(await updateItem(row, patch)));

  const addAttachment = (file: File) =>
    askView(`Enter your view password to encrypt and attach "${file.name}".`, async (pw) => {
      const current = await revealItemSecret(row.id, pw);
      const ref = await encryptAndUpload("vault", row.id, file);
      const next = { ...current, attachments: [...current.attachments, ref] };
      onChanged(await updateItemSecret(pw, row, next));
      showSecret(next);
      return true;
    }).catch((e) => setError(messageOf(e)));

  const removeAttachment = (ref: AttachmentRef) =>
    askView(`Enter your view password to delete "${ref.name}".`, async (pw) => {
      const current = await revealItemSecret(row.id, pw);
      const next = { ...current, attachments: current.attachments.filter((a) => a.id !== ref.id) };
      onChanged(await updateItemSecret(pw, row, next));
      await deleteAttachmentFile(ref);
      showSecret(next);
      return true;
    }).catch((e) => setError(messageOf(e)));

  const openAttachment = (ref: AttachmentRef, download = false) =>
    run(async () => {
      const blob = await decryptAttachment(ref);
      const url = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = ref.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } else setViewer({ ref, url });
    });

  const trash = () =>
    run(async () => {
      if (row.deletedAt && !confirm("Delete this item for good? This cannot be undone.")) return;
      await api(`/api/v1/vault/items/${row.id}`, { method: "DELETE" });
      onRemoved();
    });

  const restore = () => run(async () => onChanged(await api<VaultItem>(`/api/v1/vault/items/${row.id}/restore`, { method: "POST" })));
  const reviewed = () => run(async () => onChanged(await api<VaultItem>(`/api/v1/vault/items/${row.id}/reviewed`, { method: "POST", body: { today } })));

  const strength = secret?.password ? estimateStrength(secret.password) : null;
  const passwordAge = row.passwordChangedAt ? Math.floor((now - Date.parse(row.passwordChangedAt)) / 86_400_000) : null;
  const collection = collections.find((c) => c.id === row.collectionId);
  const secretFields = template.fields.filter((f) => f.kind === "secret" || f.kind === "secret-multiline");

  return (
    <article className="flex flex-col gap-4 card p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">
            {template.icon} {template.label}
            {collection && ` · ${collection.name}`}
          </p>
          <h2 className="truncate text-xl font-semibold">{row.browse.title}</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {!row.deletedAt && (
            <>
              <Button variant="secondary" onClick={() => meta({ favorite: !row.favorite })} aria-pressed={row.favorite} title="Favourite">
                {row.favorite ? "★" : "☆"}
              </Button>
              <Button variant="secondary" onClick={onEdit}>
                Edit
              </Button>
              <Button variant="secondary" onClick={() => meta({ archived: !row.archived })}>
                {row.archived ? "Unarchive" : "Archive"}
              </Button>
            </>
          )}
          {row.deletedAt && (
            <Button variant="secondary" onClick={restore}>
              Restore
            </Button>
          )}
          <Button variant="danger" onClick={trash} disabled={busy}>
            {row.deletedAt ? "Delete for good" : "Delete"}
          </Button>
        </div>
      </header>

      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid gap-3 sm:grid-cols-2">
        {row.browse.username && <PlainValue label={template.username ?? "Username"} value={row.browse.username} />}
        {row.browse.url && <PlainValue label="Website" value={hostOf(row.browse.url) ?? row.browse.url} href={/^https?:\/\//i.test(row.browse.url) ? row.browse.url : `https://${row.browse.url}`} />}
        {template.fields
          .filter((f) => f.kind !== "secret" && f.kind !== "secret-multiline" && row.browse.info[f.key])
          .map((f) => (
            <PlainValue key={f.key} label={f.label} value={row.browse.info[f.key]} />
          ))}
        {row.browse.hint && <PlainValue label="Number" value={row.browse.hint} />}
      </div>

      {row.browse.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {row.browse.tags.map((t) => (
            <Chip key={t}>#{t}</Chip>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-xs text-muted">
        {passwordAge !== null && template.password && <span>Password changed {passwordAge === 0 ? "today" : `${passwordAge} days ago`}</span>}
        {row.browse.twoFactor ? <Chip tone="primary">Two-step verification on</Chip> : template.password && <Chip>No two-step verification recorded</Chip>}
        {row.reviewAt && (
          <Chip tone={row.reviewAt <= today ? "danger" : "default"}>
            Review {row.reviewAt <= today ? "due" : "on"} {row.reviewAt}
          </Chip>
        )}
        {row.reviewAt && row.reviewAt <= today && (
          <button type="button" className="font-medium text-primary hover:underline" onClick={reviewed}>
            Mark reviewed
          </button>
        )}
      </div>

      <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">Secrets</h3>
          {secret ? (
            <Button variant="ghost" onClick={() => setSecret(null)}>
              Hide all
            </Button>
          ) : (
            <div className="flex gap-2">
              {template.password && (
                <Button variant="secondary" onClick={copyPassword}>
                  Copy password
                </Button>
              )}
              <Button onClick={reveal}>Reveal</Button>
            </div>
          )}
        </div>

        {!secret && <p className="text-sm text-muted">Hidden. Revealing or copying asks for your view password and is recorded in the activity history.</p>}

        {secret && (
          <div className="flex flex-col gap-3">
            {template.password && secret.password && (
              <>
                <SecretValue label="Password" value={secret.password} recordId={row.id} />
                {strength && (
                  <p className="text-xs text-muted">
                    Strength: {strength.label}
                    {strength.warnings[0] ? ` · ${strength.warnings[0]}` : ""}
                  </p>
                )}
              </>
            )}
            {secretFields
              .filter((f) => secret.secrets[f.key])
              .map((f) => (
                <SecretValue key={f.key} label={f.label} value={secret.secrets[f.key]} multiline={f.kind === "secret-multiline"} recordId={row.id} />
              ))}
            {secret.custom.map((c, i) =>
              c.secret ? <SecretValue key={i} label={c.label} value={c.value} recordId={row.id} /> : <PlainValue key={i} label={c.label} value={c.value} />,
            )}
            {secret.notes && (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted">Notes</span>
                <p className="whitespace-pre-wrap rounded-lg bg-surface-raised px-3 py-2 text-sm">{secret.notes}</p>
              </div>
            )}
            {secret.history.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Previous passwords ({secret.history.length})</summary>
                <ul className="mt-2 flex flex-col gap-2">
                  {secret.history.map((h, i) => (
                    <li key={i}>
                      <SecretValue label={`Until ${new Date(h.changedAt).toLocaleDateString()}`} value={h.password} recordId={row.id} />
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <div className="flex flex-col gap-2">
              <span className="text-xs text-muted">Encrypted attachments</span>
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

        {!row.deletedAt && <AttachButtons onFile={addAttachment} disabled={busy} />}
      </section>

      <Dialog open={viewer !== null} title={viewer?.ref.name ?? ""} onClose={() => setViewer(null)}>
        {viewer && <DecryptedPreview mime={viewer.ref.mime} url={viewer.url} />}
      </Dialog>
    </article>
  );
}

export function AttachButtons({ onFile, disabled }: { onFile: (file: File) => void; disabled?: boolean }) {
  const pick = (capture: boolean) => {
    const input = document.createElement("input");
    input.type = "file";
    if (capture) {
      input.accept = "image/*";
      input.capture = "environment";
    }
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) onFile(file);
    };
    input.click();
  };
  return (
    <div className="flex gap-2">
      <Button variant="secondary" onClick={() => pick(true)} disabled={disabled} title="Take a photo">
        📷 Camera
      </Button>
      <Button variant="secondary" onClick={() => pick(false)} disabled={disabled} title="Attach a file">
        📎 Attach file
      </Button>
    </div>
  );
}

/** Shows decrypted bytes from a blob: URL. PDFs and text in a sandboxed frame. */
export function DecryptedPreview({ mime, url }: { mime: string; url: string }) {
  if (mime.startsWith("image/")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="max-h-[70dvh] w-full object-contain" />;
  }
  if (mime === "application/pdf") return <PdfView url={url} />;
  if (mime.startsWith("text/")) return <TextPreview url={url} />;
  return <p className="text-sm text-muted">This file type cannot be previewed. Use Download.</p>;
}

function TextPreview({ url }: { url: string }) {
  const [text, setText] = useState<string>();
  useEffect(() => {
    void fetch(url)
      .then((r) => r.text())
      .then((t) => setText(t.slice(0, 200_000)));
  }, [url]);
  return <pre className="max-h-[70dvh] overflow-auto whitespace-pre-wrap rounded-lg bg-surface-raised p-3 text-sm">{text ?? "Loading…"}</pre>;
}
