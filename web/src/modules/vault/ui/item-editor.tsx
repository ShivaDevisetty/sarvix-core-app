"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { VAULT_CATEGORIES, type VaultCategory, type VaultItem } from "@/contract/vault";
import { messageOf } from "@/lib/api-client";
import { generatePassword } from "../generator";
import { CATEGORY_TEMPLATES, emptySecret, maskedHint, withPasswordChange, type ItemBrowse, type ItemSecret } from "../items";
import { createItem, revealItemSecret, updateItemSecret } from "../ops";
import { newId, vaultStatus } from "../session";
import { estimateStrength } from "../strength";
import type { Collection, Row } from "./use-vault-data";
import { useViewPassword } from "./view-prompt";

const REVIEW_INTERVALS = [30, 60, 90, 180, 365];

export function ItemEditor({
  row,
  category: initialCategory,
  collections,
  onCancel,
  onSaved,
}: {
  row?: Row;
  category?: VaultCategory;
  collections: Collection[];
  onCancel: () => void;
  onSaved: (item: VaultItem) => void | Promise<void>;
}) {
  const askView = useViewPassword();
  const [category, setCategory] = useState<VaultCategory>(row?.category ?? initialCategory ?? "login");
  const [browse, setBrowse] = useState<ItemBrowse>(row?.browse ?? { title: "", tags: [], info: {} });
  const [secret, setSecret] = useState<ItemSecret | null>(row ? null : emptySecret());
  const [collectionId, setCollectionId] = useState(row?.collectionId ?? "");
  const [favorite, setFavorite] = useState(row?.favorite ?? false);
  const [reviewAt, setReviewAt] = useState(row?.reviewAt ?? "");
  const [reviewEvery, setReviewEvery] = useState<string>(row?.reviewEveryDays ? String(row.reviewEveryDays) : "");
  const [tagText, setTagText] = useState((row?.browse.tags ?? []).join(", "));
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // The view password entered to open this edit, used once more to save it.
  const viewRef = useRef<string | null>(null);
  const originalPassword = useRef<string | undefined>(undefined);
  const template = CATEGORY_TEMPLATES[category];

  useEffect(() => {
    if (!row) return;
    let live = true;
    void askView("Enter your view password to edit this item's secrets.", async (pw) => {
      const s = await revealItemSecret(row.id, pw);
      viewRef.current = pw;
      return s;
    }).then((s) => {
      if (!live) return;
      if (!s) onCancel();
      else {
        originalPassword.current = s.password;
        setSecret(s);
      }
    });
    return () => {
      live = false;
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row?.id]);

  if (!secret) return <p className="text-sm text-muted">Waiting for your view password…</p>;

  const setInfo = (key: string, value: string) => setBrowse((b) => ({ ...b, info: { ...b.info, [key]: value } }));
  const setSecretField = (key: string, value: string) => setSecret((s) => s && { ...s, secrets: { ...s.secrets, [key]: value } });
  const strength = secret.password ? estimateStrength(secret.password) : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!browse.title.trim()) return setError("Give the item a title.");
    const tags = [...new Set(tagText.split(",").map((t) => t.trim()).filter(Boolean))].slice(0, 20);
    const finalBrowse: ItemBrowse = {
      ...browse,
      title: browse.title.trim(),
      tags,
      hint: category === "card" ? maskedHint(secret.secrets.number) : category === "banking" ? maskedHint(secret.secrets.accountNumber) : undefined,
    };
    const keep = vaultStatus()?.settings.historyKeep ?? 5;
    const passwordChanged = Boolean(row) && secret.password !== originalPassword.current;
    const finalSecret = row ? withPasswordChange({ ...secret, password: originalPassword.current }, secret.password, keep) : secret;
    const meta = {
      collectionId: collectionId || null,
      favorite,
      reviewAt: reviewAt || null,
      reviewEveryDays: reviewEvery ? Number(reviewEvery) : null,
    };
    setBusy(true);
    setError(undefined);
    try {
      if (row) {
        const pw = viewRef.current;
        const saved = pw
          ? await updateItemSecret(pw, row, finalSecret, { browse: finalBrowse, meta: { ...meta, category }, passwordChanged })
          : await askView("Enter your view password to save.", (p) => updateItemSecret(p, row, finalSecret, { browse: finalBrowse, meta: { ...meta, category }, passwordChanged }));
        if (saved) await onSaved(saved);
      } else {
        const id = newId();
        const saved = await askView("Enter your view password to encrypt and save this item.", (pw) =>
          createItem(pw, { id, category, ...meta, browse: finalBrowse, secret: finalSecret }),
        );
        if (saved) await onSaved(saved);
      }
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5">
      <h2 className="text-lg font-semibold">{row ? "Edit item" : "New item"}</h2>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type">
          <Select value={category} onChange={(e) => setCategory(e.target.value as VaultCategory)}>
            {VAULT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_TEMPLATES[c].icon} {CATEGORY_TEMPLATES[c].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Title">
          <Input value={browse.title} onChange={(e) => setBrowse({ ...browse, title: e.target.value })} maxLength={200} required autoFocus />
        </Field>
        {template.username && (
          <Field label={template.username}>
            <Input value={browse.username ?? ""} onChange={(e) => setBrowse({ ...browse, username: e.target.value || undefined })} autoComplete="off" />
          </Field>
        )}
        {template.url && (
          <Field label="Website">
            <Input value={browse.url ?? ""} onChange={(e) => setBrowse({ ...browse, url: e.target.value || undefined })} placeholder="https://" autoComplete="off" />
          </Field>
        )}
      </div>

      {template.password && (
        <div className="flex flex-col gap-2">
          <Field label="Password">
            <div className="flex gap-2">
              <Input
                type={showPassword ? "text" : "password"}
                value={secret.password ?? ""}
                onChange={(e) => setSecret({ ...secret, password: e.target.value || undefined })}
                autoComplete="new-password"
                className="flex-1 font-mono"
              />
              <Button type="button" variant="secondary" onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? "Hide" : "Show"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setSecret({ ...secret, password: generatePassword() });
                  setShowPassword(true);
                }}
              >
                Generate
              </Button>
            </div>
          </Field>
          {strength && (
            <p className="text-xs text-muted">
              {strength.label}
              {strength.warnings[0] ? ` · ${strength.warnings[0]}` : ""}
            </p>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={browse.twoFactor ?? false} onChange={(e) => setBrowse({ ...browse, twoFactor: e.target.checked })} />
            Two-step verification is turned on for this account
          </label>
        </div>
      )}

      {template.fields.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {template.fields.map((f) => {
            const isSecret = f.kind === "secret" || f.kind === "secret-multiline";
            const value = isSecret ? (secret.secrets[f.key] ?? "") : (browse.info[f.key] ?? "");
            const set = (v: string) => (isSecret ? setSecretField(f.key, v) : setInfo(f.key, v));
            return (
              <Field key={f.key} label={f.label} hint={isSecret ? "Encrypted; shown only with the view password" : undefined}>
                {f.kind === "multiline" || f.kind === "secret-multiline" ? (
                  <Textarea value={value} onChange={(e) => set(e.target.value)} className="font-mono text-sm" spellCheck={false} />
                ) : (
                  <Input type={f.kind === "month" ? "month" : isSecret ? "password" : "text"} value={value} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} autoComplete="off" />
                )}
              </Field>
            );
          })}
          {category === "card" && <p className="text-xs text-muted sm:col-span-2">For your safety, Sarvix never stores the card&apos;s security code (CVV) or PIN.</p>}
        </div>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Custom fields</legend>
        {secret.custom.map((c, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <Input
              value={c.label}
              placeholder="Label"
              onChange={(e) => setSecret({ ...secret, custom: secret.custom.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
              className="w-40"
            />
            <Input
              value={c.value}
              placeholder="Value"
              type={c.secret ? "password" : "text"}
              onChange={(e) => setSecret({ ...secret, custom: secret.custom.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })}
              className="min-w-0 flex-1"
            />
            <label className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={c.secret}
                onChange={(e) => setSecret({ ...secret, custom: secret.custom.map((x, j) => (j === i ? { ...x, secret: e.target.checked } : x)) })}
              />
              Hide
            </label>
            <Button type="button" variant="ghost" onClick={() => setSecret({ ...secret, custom: secret.custom.filter((_, j) => j !== i) })} aria-label="Remove field">
              ✕
            </Button>
          </div>
        ))}
        <Button type="button" variant="secondary" className="self-start" onClick={() => setSecret({ ...secret, custom: [...secret.custom, { label: "", value: "", secret: true }] })}>
          + Add field
        </Button>
      </fieldset>

      <Field label="Notes" hint="Encrypted with your other secrets.">
        <Textarea value={secret.notes ?? ""} onChange={(e) => setSecret({ ...secret, notes: e.target.value || undefined })} />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tags" hint="Separate with commas.">
          <Input value={tagText} onChange={(e) => setTagText(e.target.value)} />
        </Field>
        <Field label="Collection">
          <Select value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
            <option value="">None</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Next review" hint="A reminder appears in your Calendar. Its title never names the item.">
          <Input type="date" value={reviewAt} onChange={(e) => setReviewAt(e.target.value)} />
        </Field>
        <Field label="Review every">
          <Select value={reviewEvery} onChange={(e) => setReviewEvery(e.target.value)}>
            <option value="">Do not repeat</option>
            {REVIEW_INTERVALS.map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} /> Favourite
      </label>

      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Encrypting…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
