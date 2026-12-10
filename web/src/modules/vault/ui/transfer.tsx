"use client";

import { useState } from "react";
import { Alert, Button, Card, Field, Input, Select } from "@/components/ui";
import type { CreateVaultItem, IdDocument, VaultItem } from "@/contract/vault";
import { api, messageOf } from "@/lib/api-client";
import { BACKUP_FORMAT, openBackup, readBackup, sealBackup, type BackupFile, type BackupPayload } from "../backup";
import { AAD, sealJson } from "../crypto";
import { csvColumns, duplicateKey, FORMAT_LABELS, MAX_IMPORT_BYTES, parseImport, type ColumnMapping, type ImportFormat, type ImportResult } from "../importers";
import { emptySecret, maskedHint, type ItemBrowse, type ItemSecret } from "../items";
import { newId, openBrowse, revealAll, sealBrowse, vaultStatus, withSecretKey } from "../session";
import type { Collection, Row } from "./use-vault-data";
import { useViewPassword } from "./view-prompt";

const BATCH = 200;

async function bulkCreate(view: string, items: Omit<CreateVaultItem, "authView" | "secretBlob" | "browseBlob">[], build: (id: string) => { browse: ItemBrowse; secret: ItemSecret }) {
  let created = 0;
  await withSecretKey(view, async (key, authView) => {
    for (let at = 0; at < items.length; at += BATCH) {
      const chunk = await Promise.all(
        items.slice(at, at + BATCH).map(async (i) => {
          const { browse, secret } = build(i.id);
          return { ...i, browseBlob: await sealBrowse(AAD.itemBrowse(i.id), browse), secretBlob: await sealJson(key, secret, AAD.itemSecret(i.id)) };
        }),
      );
      const res = await api<{ items: VaultItem[] }>("/api/v1/vault/items/bulk", { method: "POST", body: { authView, items: chunk } });
      created += res.items.length;
    }
  });
  return created;
}

const readFile = (file: File) => {
  if (file.size > MAX_IMPORT_BYTES) throw new Error("The file is larger than 10 MB");
  return file.text();
};

// --- Import ---------------------------------------------------------------------------

export function ImportPanel({ rows, onDone }: { rows: Row[]; onDone: () => void }) {
  const askView = useViewPassword();
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [format, setFormat] = useState<ImportFormat | "">("");
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [busy, setBusy] = useState(false);

  const existing = new Set(rows.filter((r) => !r.deletedAt).map((r) => duplicateKey({ title: r.browse.title, url: r.browse.url, username: r.browse.username })));
  const duplicates = result ? result.items.filter((i) => existing.has(duplicateKey(i))).length : 0;

  const clear = () => {
    setText(null);
    setResult(null);
    setColumns([]);
    setMapping({});
    setFileName("");
  };

  const choose = async (file: File) => {
    setError(undefined);
    setDone(undefined);
    try {
      const t = await readFile(file);
      setText(t);
      setFileName(file.name);
      setResult(null);
      if (!file.name.toLowerCase().endsWith(".json") && !file.name.toLowerCase().endsWith(".xml")) setColumns(csvColumns(t));
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const preview = () => {
    if (!text) return;
    setError(undefined);
    try {
      setResult(parseImport(text, { format: format || undefined, mapping: format === "generic-csv" ? mapping : undefined }));
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const importNow = () =>
    askView("Enter your view password to encrypt and save the imported items.", async (pw) => {
      if (!result) return;
      setBusy(true);
      try {
        const chosen = result.items.filter((i) => !skipDuplicates || !existing.has(duplicateKey(i)));
        const ids = chosen.map(() => newId());
        const byId = new Map(ids.map((id, n) => [id, chosen[n]]));
        const count = await bulkCreate(
          pw,
          ids.map((id) => ({ id, category: byId.get(id)!.category, favorite: byId.get(id)!.favorite })),
          (id) => {
            const i = byId.get(id)!;
            const secrets: Record<string, string> = { ...i.secrets, ...(i.totp ? { totp: i.totp } : {}) };
            return {
              browse: {
                title: i.title,
                username: i.username,
                url: i.url,
                tags: i.tags,
                info: i.info,
                hint: i.category === "card" ? maskedHint(secrets.number) : undefined,
              },
              secret: { ...emptySecret(), password: i.password, notes: i.notes, secrets, custom: i.custom },
            };
          },
        );
        void api("/api/v1/vault/events", { method: "POST", body: { kind: "import", detail: `${count} items` } }).catch(() => undefined);
        setDone(`Imported ${count} items. Delete the export file from your computer: it is not encrypted.`);
        clear();
        onDone();
        return true;
      } finally {
        setBusy(false);
      }
    }).catch((e) => setError(messageOf(e)));

  return (
    <Card
      title="Import from another password manager"
      description="The export file is read on this device, encrypted, then saved. Its unencrypted text is never uploaded or kept."
    >
      {done && <Alert tone="success">{done}</Alert>}
      <Field label="Export file" hint="Bitwarden, 1Password, KeePass, Chrome, Edge, Firefox, Safari, or any CSV. Up to 10 MB.">
        <input
          type="file"
          accept=".csv,.json,.xml,text/csv,application/json,text/xml"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void choose(f);
            e.target.value = "";
          }}
        />
      </Field>
      {text !== null && (
        <>
          <p className="text-sm">
            Chosen: <strong>{fileName}</strong>
          </p>
          <Field label="Format">
            <Select value={format} onChange={(e) => setFormat(e.target.value as ImportFormat | "")}>
              <option value="">Detect automatically</option>
              {Object.entries(FORMAT_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          {format === "generic-csv" && (
            <div className="grid gap-2 sm:grid-cols-2">
              {(["title", "url", "username", "password", "notes"] as const).map((field) => (
                <Field key={field} label={`Column for ${field}`}>
                  <Select value={mapping[field] ?? ""} onChange={(e) => setMapping({ ...mapping, [field]: e.target.value || undefined })}>
                    <option value="">None</option>
                    {columns.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={preview}>
              Review
            </Button>
            <Button variant="ghost" onClick={clear}>
              Cancel
            </Button>
          </div>
        </>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {result && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            Found <strong>{result.items.length}</strong> items as {FORMAT_LABELS[result.format]}
            {result.skipped > 0 && `, skipped ${result.skipped} empty or unsupported entries`}.
          </p>
          {result.warnings.map((w) => (
            <Alert key={w}>{w}</Alert>
          ))}
          {duplicates > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
              Skip {duplicates} that are already in the Vault (same title, website and username)
            </label>
          )}
          <ul className="max-h-64 overflow-y-auto rounded-lg border border-border text-sm">
            {result.items.slice(0, 200).map((i, n) => (
              <li key={n} className="flex justify-between gap-2 border-b border-border px-3 py-1.5 last:border-0">
                <span className="truncate">{i.title}</span>
                <span className="truncate text-muted">{i.username ?? i.url ?? i.category}</span>
              </li>
            ))}
          </ul>
          <Button onClick={importNow} disabled={busy || result.items.length === 0} className="self-start">
            {busy ? "Encrypting…" : `Import ${skipDuplicates ? result.items.length - duplicates : result.items.length} items`}
          </Button>
        </div>
      )}
    </Card>
  );
}

// --- Backup and restore -----------------------------------------------------------------

export function BackupPanel({ rows, collections, onRestored }: { rows: Row[]; collections: Collection[]; onRestored: () => void }) {
  const askView = useViewPassword();
  const [includeIds, setIncludeIds] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [pending, setPending] = useState<{ file: BackupFile; name: string } | null>(null);
  const [backupPassword, setBackupPassword] = useState("");
  const lastBackup = vaultStatus()?.lastBackupAt;

  const download = () =>
    askView("Enter your view password to make an encrypted backup. The backup opens with this view password.", async (pw) => {
      setBusy(true);
      setError(undefined);
      try {
        const all = await revealAll(pw, "backup", includeIds);
        all.viewWrapKey.fill(0);
        const secrets = new Map(all.items.map((i) => [i.id, i.secret]));
        const names = new Map(collections.map((c) => [c.id, c.name]));
        const payload: BackupPayload = {
          items: rows
            .filter((r) => !r.deletedAt && secrets.has(r.id))
            .map((r) => ({
              id: r.id,
              category: r.category,
              favorite: r.favorite,
              archived: r.archived,
              collection: r.collectionId ? names.get(r.collectionId) : undefined,
              reviewAt: r.reviewAt,
              reviewEveryDays: r.reviewEveryDays,
              browse: r.browse,
              secret: secrets.get(r.id),
            })),
          documents: [],
        };
        if (includeIds && all.documents.length) {
          const docSecrets = new Map(all.documents.map((d) => [d.id, d.secret]));
          const { documents } = await api<{ documents: IdDocument[] }>("/api/v1/ids");
          for (const d of documents.filter((x) => !x.deletedAt && docSecrets.has(x.id))) {
            payload.documents.push({
              id: d.id,
              type: d.type,
              country: d.country,
              label: d.label,
              issueDate: d.issueDate,
              expiryDate: d.expiryDate,
              lifetime: d.lifetime,
              status: d.status,
              reminderDays: d.reminderDays,
              browse: await openBrowse(AAD.idBrowse(d.id), d.browseBlob),
              secret: docSecrets.get(d.id),
            });
          }
        }
        const file = await sealBackup(payload, { password: pw, kdf: vaultStatus()!.kdf! });
        const blob = new Blob([JSON.stringify(file)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `sarvix-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        await api("/api/v1/vault/events", { method: "POST", body: { kind: "backup", detail: `${file.counts.items} items, ${file.counts.documents} IDs` } });
        setMessage(`Backup made with ${file.counts.items} items and ${file.counts.documents} ID documents. Attachments stay in your storage and are not in the backup.`);
        return true;
      } catch (e) {
        setError(messageOf(e));
      } finally {
        setBusy(false);
      }
    });

  const chooseRestore = async (f: File) => {
    setError(undefined);
    setMessage(undefined);
    try {
      setPending({ file: readBackup(await readFile(f)), name: f.name });
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const restore = () =>
    askView(
      "Enter your current view password to encrypt the restored items.",
      async (current) => {
        if (!pending) return;
        setBusy(true);
        try {
          const payload = await openBackup(pending.file, backupPassword || current);
          const known = new Set(rows.map((r) => r.id));
          const keyOf = new Set(rows.filter((r) => !r.deletedAt).map((r) => duplicateKey({ title: r.browse.title, url: r.browse.url, username: r.browse.username })));
          const items = payload.items.filter((i) => {
            const b = i.browse as ItemBrowse;
            return !known.has(i.id) && !keyOf.has(duplicateKey({ title: b.title, url: b.url, username: b.username }));
          });
          const byId = new Map(items.map((i) => [i.id, i]));
          const created = items.length
            ? await bulkCreate(
                current,
                items.map((i) => ({ id: i.id, category: i.category as CreateVaultItem["category"], favorite: i.favorite, reviewAt: i.reviewAt, reviewEveryDays: i.reviewEveryDays })),
                (id) => ({ browse: byId.get(id)!.browse as ItemBrowse, secret: byId.get(id)!.secret as ItemSecret }),
              )
            : 0;
          let docs = 0;
          if (payload.documents.length) {
            const { documents: existing } = await api<{ documents: IdDocument[] }>("/api/v1/ids");
            const have = new Set(existing.map((d) => d.id));
            await withSecretKey(current, async (key, authView) => {
              for (const d of payload.documents.filter((x) => !have.has(x.id))) {
                await api("/api/v1/ids", {
                  method: "POST",
                  body: {
                    id: d.id,
                    type: d.type,
                    country: d.country,
                    label: d.label,
                    issueDate: d.issueDate,
                    expiryDate: d.expiryDate,
                    lifetime: d.lifetime,
                    reminderDays: d.reminderDays,
                    browseBlob: await sealBrowse(AAD.idBrowse(d.id), d.browse),
                    secretBlob: await sealJson(key, d.secret, AAD.idSecret(d.id)),
                    authView,
                  },
                });
                docs++;
              }
            });
          }
          void api("/api/v1/vault/events", { method: "POST", body: { kind: "restore_backup", detail: `${created} items, ${docs} IDs` } }).catch(() => undefined);
          setMessage(`Restored ${created} items and ${docs} ID documents. ${payload.items.length - created} items were already in the Vault and were skipped.`);
          setPending(null);
          setBackupPassword("");
          onRestored();
          return true;
        } finally {
          setBusy(false);
        }
      },
    ).catch((e) => setError(messageOf(e)));

  return (
    <div className="flex flex-col gap-4">
      <Card
        title="Encrypted backup"
        description={`Download every item${includeIds ? " and My IDs document" : ""} as one encrypted file. It opens only with your view password as it is today.`}
      >
        <p className="text-sm text-muted">{lastBackup ? `Last backup: ${new Date(lastBackup).toLocaleString()}` : "You have not made a backup yet."}</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={includeIds} onChange={(e) => setIncludeIds(e.target.checked)} /> Include My IDs
        </label>
        <Button onClick={download} disabled={busy} className="self-start">
          {busy ? "Working…" : "Download encrypted backup"}
        </Button>
      </Card>
      <Card title="Restore a backup" description="Adds what is missing from a Sarvix Vault backup. Items already in the Vault are skipped; nothing is overwritten.">
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void chooseRestore(f);
            e.target.value = "";
          }}
        />
        {pending && (
          <div className="flex flex-col gap-2 text-sm">
            <p>
              <strong>{pending.name}</strong>: made {new Date(pending.file.createdAt).toLocaleString()}, {pending.file.counts.items} items, {pending.file.counts.documents} ID
              documents.
            </p>
            <Field label="View password when the backup was made" hint="Leave empty if it has not changed since.">
              <Input type="password" autoComplete="off" value={backupPassword} onChange={(e) => setBackupPassword(e.target.value)} />
            </Field>
            <div className="flex gap-2">
              <Button onClick={restore} disabled={busy}>
                {busy ? "Restoring…" : "Restore"}
              </Button>
              <Button variant="ghost" onClick={() => setPending(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Card>
      {message && <Alert tone="success">{message}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      <p className="text-xs text-muted">Backup files are recognised by their format name ({BACKUP_FORMAT}).</p>
    </div>
  );
}
