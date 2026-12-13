"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { ID_REMINDER_DAYS, ID_TYPES, type IdDocument, type IdType } from "@/contract/vault";
import { messageOf } from "@/lib/api-client";
import { encryptAndUpload } from "@/modules/vault/attachments";
import { newId } from "@/modules/vault/session";
import { useViewPassword } from "@/modules/vault/ui/view-prompt";
import { scanImage, type ScanResult } from "../ocr";
import { createDoc, renewDoc, revealDoc, updateDocSecret, type DocRow } from "../ops";
import { allCountries, countryFromMrz, numberLooksValid, TEMPLATE_COUNTRIES, templateFor, typeLabel } from "../templates";
import { emptyDocSecret, lastFour, type DocBrowse, type DocSecret } from "../types";

export type EditorMode = { kind: "new"; scan?: boolean } | { kind: "edit"; doc: DocRow } | { kind: "renew"; doc: DocRow };

const MRZ_TYPES: Record<string, IdType> = { P: "passport", V: "visa", I: "national_id", A: "national_id", C: "national_id" };

export function DocEditor({
  mode,
  docs,
  onCancel,
  onSaved,
}: {
  mode: EditorMode;
  docs: DocRow[];
  onCancel: () => void;
  onSaved: (doc: IdDocument, warning?: string) => void | Promise<void>;
}) {
  const askView = useViewPassword();
  const base = mode.kind === "new" ? undefined : mode.doc;
  const [type, setType] = useState<IdType>(base?.type ?? "passport");
  const [country, setCountry] = useState(base?.country ?? "IN");
  const [label, setLabel] = useState(base?.label ?? "");
  const [browse, setBrowse] = useState<DocBrowse>(base ? { ...base.browse, info: { ...base.browse.info } } : { info: {} });
  const [secret, setSecret] = useState<DocSecret | null>(mode.kind === "edit" ? null : emptyDocSecret());
  const [issueDate, setIssueDate] = useState(mode.kind === "edit" ? (base?.issueDate ?? "") : "");
  const [expiryDate, setExpiryDate] = useState(mode.kind === "edit" ? (base?.expiryDate ?? "") : "");
  const [lifetime, setLifetime] = useState(base?.lifetime ?? false);
  const [reminderDays, setReminderDays] = useState<number[]>(base?.reminderDays ?? [90, 30, 7]);
  const [relatedIds, setRelatedIds] = useState<string[]>(base?.relatedIds ?? []);
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [keepScan, setKeepScan] = useState(true);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const viewRef = useRef<string | null>(null);
  const warning = useRef<string | undefined>(undefined);
  const template = templateFor(type, country);
  const countries = TEMPLATE_COUNTRIES.some((c) => c.code === country) ? TEMPLATE_COUNTRIES : [...TEMPLATE_COUNTRIES, { code: country, name: country }];
  const [moreCountries, setMoreCountries] = useState(false);
  const countryList = moreCountries ? allCountries() : countries;
  const numberValid = numberLooksValid(template, secret?.number ?? "");

  useEffect(() => {
    if (mode.kind !== "edit") return;
    let live = true;
    void askView("Enter your view password to edit this document's protected details.", async (pw) => {
      const s = await revealDoc(mode.doc.id, pw);
      viewRef.current = pw;
      return s;
    }).then((s) => {
      if (!live) return;
      if (!s) onCancel();
      else setSecret(s);
    });
    return () => {
      live = false;
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickScan = (capture: boolean) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (capture) input.capture = "environment";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setScanFile(file);
      setScanning(0);
      setError(undefined);
      try {
        const result = await scanImage(file, setScanning);
        setScan(result);
        applyScan(result);
      } catch (e) {
        setError(`Could not read the image: ${messageOf(e)}`);
      } finally {
        setScanning(null);
      }
    };
    input.click();
  };

  const applyScan = (r: ScanResult) => {
    if (r.mrz) {
      const m = r.mrz;
      const t = MRZ_TYPES[m.documentCode[0]] ?? type;
      setType(t);
      const c = countryFromMrz(m.issuingState);
      if (c) setCountry(c);
      setBrowse((b) => ({ ...b, holder: [m.givenNames, m.surname].filter(Boolean).join(" ") || b.holder, info: { ...b.info, ...(m.nationality ? { nationality: m.nationality } : {}) } }));
      setSecret((s) => s && { ...s, number: m.documentNumber || s.number });
      if (m.expiryDate) setExpiryDate(m.expiryDate);
      if (!label) setLabel(templateFor(t, c ?? country).label);
    } else {
      // No MRZ: offer the dates and numbers found; the earliest date is usually issue, the latest expiry.
      if (r.dates.length >= 2) {
        const sorted = [...r.dates].sort();
        setIssueDate((d) => d || sorted[sorted.length - 2]);
        setExpiryDate((d) => d || sorted[sorted.length - 1]);
      }
      if (r.numbers[0]) setSecret((s) => s && { ...s, number: s.number || r.numbers[0] });
    }
  };

  if (!secret) return <p className="text-sm text-muted">Waiting for your view password…</p>;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalLabel = (label || template.label).trim();
    if (!lifetime && template.expires && !expiryDate && !confirm("Save without an expiry date? No reminders will be set.")) return;
    if (issueDate && expiryDate && expiryDate < issueDate) return setError("The expiry date is before the issue date.");
    const finalBrowse: DocBrowse = { ...browse, numberHint: lastFour(secret.number) };
    const meta = {
      type,
      country,
      label: finalLabel,
      issueDate: issueDate || null,
      expiryDate: lifetime ? null : expiryDate || null,
      lifetime,
      relatedIds,
      reminderDays: reminderDays as (typeof ID_REMINDER_DAYS)[number][],
    };
    setBusy(true);
    setError(undefined);
    try {
      let saved: IdDocument | undefined;
      if (mode.kind === "edit") {
        const write = (pw: string) => updateDocSecret(pw, mode.doc, secret, finalBrowse, meta);
        saved = viewRef.current ? await write(viewRef.current) : await askView("Enter your view password to save.", write);
      } else {
        const id = newId();
        saved = await askView(
          mode.kind === "renew" ? "Enter your view password to save the renewed document." : "Enter your view password to encrypt and save this document.",
          async (pw) => {
            const input = { id, ...meta, browse: finalBrowse, secret };
            const doc = mode.kind === "renew" ? await renewDoc(pw, mode.doc.id, input) : await createDoc(pw, input);
            // An attachment links to an existing record, so the kept scan is added once the document is saved.
            if (!scanFile || !keepScan) return doc;
            try {
              const ref = await encryptAndUpload("id", id, scanFile);
              return await updateDocSecret(pw, doc, { ...secret, attachments: [...secret.attachments, ref] }, finalBrowse);
            } catch (e) {
              warning.current = `The document was saved, but the photo could not be attached: ${messageOf(e)}`;
              return doc;
            }
          },
        );
      }
      if (saved) await onSaved(saved, warning.current);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const others = docs.filter((d) => d.id !== base?.id && !d.deletedAt && d.status !== "renewed");

  return (
    <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5">
      <h2 className="text-lg font-semibold">{mode.kind === "new" ? "Add a document" : mode.kind === "renew" ? `Renew ${mode.doc.label}` : "Edit document"}</h2>
      {mode.kind === "renew" && <p className="text-sm text-muted">Enter the new document. The old one is kept in Archived with a link to this one, and its reminders stop.</p>}

      <div className="flex flex-col gap-2 rounded-xl border border-dashed border-border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Scan to fill in</span>
          <Button type="button" variant="secondary" onClick={() => pickScan(true)} disabled={scanning !== null}>
            📷 Camera
          </Button>
          <Button type="button" variant="secondary" onClick={() => pickScan(false)} disabled={scanning !== null}>
            Choose a photo
          </Button>
        </div>
        <p className="text-xs text-muted">Read on this device. The photo and the text are not uploaded unless you keep the photo as an encrypted attachment.</p>
        {scanning !== null && <p className="text-sm" role="status">Reading… {Math.round(scanning * 100)}%</p>}
        {scan && (
          <Alert tone={scan.mrz?.valid ? "success" : "info"}>
            {scan.mrz
              ? scan.mrz.valid
                ? "Read the machine-readable zone; its check digits match. Check every field below."
                : "Read the machine-readable zone, but some check digits do not match. Check the number and dates carefully."
              : "No machine-readable zone found. Dates and numbers that looked likely were filled in; check them."}
          </Alert>
        )}
        {scanFile && mode.kind !== "edit" && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={keepScan} onChange={(e) => setKeepScan(e.target.checked)} /> Keep the photo as an encrypted attachment
          </label>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type">
          <Select value={type} onChange={(e) => setType(e.target.value as IdType)}>
            {ID_TYPES.map((t) => (
              <option key={t} value={t}>
                {typeLabel(t)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Issuing country">
          <Select
            value={country}
            onChange={(e) => (e.target.value === "__more" ? setMoreCountries(true) : setCountry(e.target.value))}
          >
            {countryList.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
            {!moreCountries && <option value="__more">More countries…</option>}
          </Select>
        </Field>
        <Field label="Label" hint="Shown in lists and used for reminders inside Sarvix. Avoid numbers.">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={template.label} maxLength={60} />
        </Field>
        <Field label="Family member" hint="Optional, for example a child's name or 'Mum'.">
          <Input value={browse.member ?? ""} onChange={(e) => setBrowse({ ...browse, member: e.target.value || undefined })} maxLength={60} />
        </Field>
        <Field label="Holder's name">
          <Input value={browse.holder ?? ""} onChange={(e) => setBrowse({ ...browse, holder: e.target.value || undefined })} autoComplete="off" />
        </Field>
        <Field label="Issuing authority">
          <Input value={browse.authority ?? ""} onChange={(e) => setBrowse({ ...browse, authority: e.target.value || undefined })} />
        </Field>
        <Field
          label={template.number}
          hint="Encrypted; only the last 4 characters are shown without the view password."
          error={numberValid === false ? `This does not look like a ${template.label} number. Check it.` : undefined}
        >
          <Input value={secret.number ?? ""} onChange={(e) => setSecret({ ...secret, number: e.target.value || undefined })} autoComplete="off" spellCheck={false} className="font-mono" />
        </Field>
        <Field label="Issued">
          <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
        {!lifetime && (
          <Field label="Expires">
            <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
          </Field>
        )}
        <label className="flex items-center gap-2 self-end pb-3 text-sm">
          <input type="checkbox" checked={lifetime} onChange={(e) => setLifetime(e.target.checked)} /> Does not expire
        </label>
      </div>

      {!lifetime && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Remind me before it expires</legend>
          <div className="flex flex-wrap gap-3">
            {ID_REMINDER_DAYS.map((d) => (
              <label key={d} className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={reminderDays.includes(d)}
                  onChange={(e) => setReminderDays(e.target.checked ? [...reminderDays, d] : reminderDays.filter((x) => x !== d))}
                />
                {d === 1 ? "1 day" : d >= 60 && d % 30 === 0 ? `${d / 30} months` : `${d} days`}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted">Reminders appear in your Calendar as &quot;{typeLabel(type)} expires&quot;, without names or numbers.</p>
        </fieldset>
      )}

      {template.fields.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {template.fields.map((f) =>
            f.secret ? (
              <Field key={f.key} label={f.label} hint="Encrypted">
                <Input value={secret.secrets[f.key] ?? ""} onChange={(e) => setSecret({ ...secret, secrets: { ...secret.secrets, [f.key]: e.target.value } })} autoComplete="off" />
              </Field>
            ) : (
              <Field key={f.key} label={f.label}>
                <Input value={browse.info[f.key] ?? ""} onChange={(e) => setBrowse({ ...browse, info: { ...browse.info, [f.key]: e.target.value } })} />
              </Field>
            ),
          )}
        </div>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Custom fields</legend>
        {secret.custom.map((c, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <Input value={c.label} placeholder="Label" className="w-40" onChange={(e) => setSecret({ ...secret, custom: secret.custom.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
            <Input
              value={c.value}
              placeholder="Value"
              type={c.secret ? "password" : "text"}
              className="min-w-0 flex-1"
              onChange={(e) => setSecret({ ...secret, custom: secret.custom.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })}
            />
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={c.secret} onChange={(e) => setSecret({ ...secret, custom: secret.custom.map((x, j) => (j === i ? { ...x, secret: e.target.checked } : x)) })} />
              Hide
            </label>
            <Button type="button" variant="ghost" aria-label="Remove field" onClick={() => setSecret({ ...secret, custom: secret.custom.filter((_, j) => j !== i) })}>
              ✕
            </Button>
          </div>
        ))}
        <Button type="button" variant="secondary" className="self-start" onClick={() => setSecret({ ...secret, custom: [...secret.custom, { label: "", value: "", secret: false }] })}>
          + Add field
        </Button>
      </fieldset>

      <Field label="Notes" hint="Encrypted.">
        <Textarea value={secret.notes ?? ""} onChange={(e) => setSecret({ ...secret, notes: e.target.value || undefined })} />
      </Field>

      {others.length > 0 && (
        <Field label="Related documents" hint="For example the visa or permit in this passport.">
          <select
            multiple
            value={relatedIds}
            onChange={(e) => setRelatedIds(Array.from(e.target.selectedOptions, (o) => o.value))}
            className="min-h-24 rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          >
            {others.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label} ({d.country})
              </option>
            ))}
          </select>
        </Field>
      )}

      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || scanning !== null}>
          {busy ? "Encrypting…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
