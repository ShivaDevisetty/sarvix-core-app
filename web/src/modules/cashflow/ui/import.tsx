"use client";

import { useState } from "react";
import type { ImportBatch, ImportCommitted, ImportMapping, ImportPreview } from "@/contract/cashflow";
import { DATE_FORMATS } from "@/contract/cashflow";
import { api } from "@/lib/api-client";
import { Alert, Button, Chip, Field, Input, Select } from "@/components/ui";
import { ErrorNote, PageHead, cx, fmtDate, useAction, useLoad } from "@/modules/life/ui/kit";
import { CashflowNav, CategoryOptions, PrivacyProvider, money, parseMoney, useLookups } from "./shared";

const STATUS: Record<string, string> = { new: "New", duplicate: "Already imported", matched: "Matches an entry", skipped: "Skipped", imported: "Imported" };
const MAX = 2_000_000;

/**
 * CSV statement import: pick a file, check the columns, review the rows
 * (duplicates and matches are skipped by default), then add them.
 * The file is read in the browser and parsed on the server; it isn't kept.
 */
export function ImportView() {
  const look = useLookups();
  const past = useLoad<{ items: ImportBatch[] }>("/api/v1/cashflow/imports");
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [statement, setStatement] = useState({ balance: "", negative: false, date: "" });
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [done, setDone] = useState<ImportCommitted | null>(null);
  const act = useAction();
  const account = look.accounts.find((a) => a.id === accountId);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX) return act.setError("That file is too big (2 MB at most). Split it by date and import each part.");
    const csv = await f.text();
    setFile({ name: f.name, csv });
    setBatch(null);
    setDone(null);
    const p = await act.run(() => api<ImportPreview>("/api/v1/cashflow/imports/preview", { method: "POST", body: { csv } }));
    if (p) {
      setPreview(p);
      setMapping(p.guess ?? { hasHeader: true, delimiter: p.delimiter as ImportMapping["delimiter"], dateColumn: 0, dateFormat: "YYYY-MM-DD", descriptionColumn: 1, amountColumn: 2, decimal: ".", negateAmounts: false });
    }
  };
  const create = async () => {
    if (!file || !mapping || !account) return;
    const bal = statement.balance ? parseMoney(statement.balance.replace(/^-/, ""), account.currency) : null;
    const b = await act.run(() => api<ImportBatch>("/api/v1/cashflow/imports", { method: "POST", body: {
      accountId, fileName: file.name, csv: file.csv, mapping,
      statementBalanceMinor: bal ? (statement.negative || statement.balance.startsWith("-") ? `-${bal}` : bal) : null,
      statementDate: statement.date || null,
    } }));
    if (b) setBatch(b);
  };
  const patch = async (rowIds: string[], body: { status?: "new" | "skipped"; categoryId?: string | null }) => {
    if (!batch) return;
    const b = await act.run(() => api<ImportBatch>(`/api/v1/cashflow/imports/${batch.id}`, { method: "PATCH", body: { rowIds, ...body } }));
    if (b) setBatch(b);
  };
  const commit = async () => {
    if (!batch) return;
    const r = await act.run(() => api<ImportCommitted>(`/api/v1/cashflow/imports/${batch.id}/commit`, { method: "POST" }));
    if (r) {
      setDone(r);
      setBatch(null);
      setFile(null);
      setPreview(null);
      void past.reload();
    }
  };
  const discard = async () => {
    if (batch && (await act.run(() => api(`/api/v1/cashflow/imports/${batch.id}`, { method: "DELETE" })))) {
      setBatch(null);
      void past.reload();
    }
  };
  const cols = preview ? (preview.headers.length ? preview.headers : (preview.sample[0] ?? []).map((_, i) => `Column ${i + 1}`)) : [];
  const colSelect = (label: string, key: "dateColumn" | "descriptionColumn" | "amountColumn" | "debitColumn" | "creditColumn", optional = false) => mapping && (
    <Field label={label}>
      <Select value={mapping[key] ?? ""} onChange={(e) => setMapping({ ...mapping, [key]: e.target.value === "" ? null : Number(e.target.value) })}>
        {optional && <option value="">—</option>}
        {cols.map((c, i) => <option key={i} value={i}>{c || `Column ${i + 1}`}</option>)}
      </Select>
    </Field>
  );
  const counts = batch ? batch.rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {}) : {};

  return (
    <PrivacyProvider on={false}>
      <div className="flex flex-col gap-5">
        <PageHead title="Import a statement"><CashflowNav /></PageHead>
        <p className="text-sm text-muted">Download a CSV statement from your bank, then add it here. Sarvix reads the file once and doesn&apos;t keep it. Rows already in Sarvix are found and skipped.</p>
        <ErrorNote error={act.error ?? look.error} />
        {done && <Alert>Added {done.imported} entries{done.skipped ? `, skipped ${done.skipped}` : ""}.{done.reconciliation && (BigInt(done.reconciliation.differenceMinor) === 0n ? " The balance matches the statement." : ` The balance differs from the statement by ${money(done.reconciliation.differenceMinor, account?.currency ?? "INR", { sign: true })}.`)}</Alert>}

        {!batch && (
          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Account"><Select value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Choose…</option>{look.accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</Select></Field>
              <Field label="CSV file"><Input type="file" accept=".csv,text/csv,.txt" disabled={!accountId} onChange={(e) => void pick(e.target.files?.[0])} /></Field>
            </div>
            {preview && mapping && (
              <>
                <h2 className="font-semibold">Columns</h2>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-xs">
                    <thead><tr>{cols.map((c, i) => <th key={i} className="p-1 text-left text-muted">{c}</th>)}</tr></thead>
                    <tbody>{preview.sample.slice(0, 5).map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className="max-w-40 truncate p-1">{c}</td>)}</tr>)}</tbody>
                  </table>
                </div>
                <p className="text-xs text-muted">{preview.rows} rows. Check the guess below.</p>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                  {colSelect("Date", "dateColumn")}
                  <Field label="Date format"><Select value={mapping.dateFormat} onChange={(e) => setMapping({ ...mapping, dateFormat: e.target.value as ImportMapping["dateFormat"] })}>{DATE_FORMATS.map((d) => <option key={d}>{d}</option>)}</Select></Field>
                  {colSelect("Description", "descriptionColumn")}
                  {colSelect("Amount (one column)", "amountColumn", true)}
                  {colSelect("Money out", "debitColumn", true)}
                  {colSelect("Money in", "creditColumn", true)}
                  <Field label="Decimal mark"><Select value={mapping.decimal} onChange={(e) => setMapping({ ...mapping, decimal: e.target.value as "." | "," })}><option value=".">1,234.50</option><option value=",">1.234,50</option></Select></Field>
                </div>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={mapping.hasHeader} onChange={(e) => setMapping({ ...mapping, hasHeader: e.target.checked })} /> First row is headings</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={mapping.negateAmounts} onChange={(e) => setMapping({ ...mapping, negateAmounts: e.target.checked })} /> Spending shows as positive (flip signs)</label>
                </div>
                <h2 className="font-semibold">Statement balance (optional)</h2>
                <div className="grid grid-cols-2 gap-2">
                  <Field label={`Closing balance${account ? ` (${account.currency})` : ""}`}><Input inputMode="decimal" value={statement.balance} onChange={(e) => setStatement({ ...statement, balance: e.target.value })} /></Field>
                  <Field label="On"><Input type="date" value={statement.date} onChange={(e) => setStatement({ ...statement, date: e.target.value })} /></Field>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={statement.negative} onChange={(e) => setStatement({ ...statement, negative: e.target.checked })} /> Balance is owed (card)</label>
                <div><Button onClick={create} disabled={act.busy || !account}>Review rows</Button></div>
              </>
            )}
          </section>
        )}

        {batch && account && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{batch.fileName}</h2>
              <span className="flex flex-wrap gap-1 text-xs">{Object.entries(counts).map(([k, n]) => <Chip key={k}>{STATUS[k]}: {n}</Chip>)}</span>
            </div>
            {batch.errors.length > 0 && <Alert>{batch.errors.length} rows couldn&apos;t be read (first: row {batch.errors[0].rowNo}, {batch.errors[0].message}). They are left out.</Alert>}
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Select aria-label="Category for all new rows" value="" onChange={(e) => e.target.value && void patch(batch.rows.filter((r) => r.status === "new").map((r) => r.id), { categoryId: e.target.value })}>
                <option value="">Set category for all new rows…</option>
                <CategoryOptions categories={look.categories} />
              </Select>
            </div>
            <ul className="flex max-h-[60dvh] flex-col divide-y divide-border overflow-auto rounded-2xl border border-border bg-surface">
              {batch.rows.map((r) => (
                <li key={r.id} className={cx("flex flex-wrap items-center gap-2 px-3 py-2 text-sm", r.status !== "new" && "text-muted")}>
                  <input type="checkbox" aria-label={`Import row ${r.rowNo}`} checked={r.status === "new"} disabled={r.status === "imported"} onChange={(e) => void patch([r.id], { status: e.target.checked ? "new" : "skipped" })} />
                  <span className="w-24 shrink-0">{fmtDate(r.date, { day: "numeric", month: "short", year: "2-digit" })}</span>
                  <span className="min-w-0 flex-1 truncate">{r.description}</span>
                  {r.status !== "new" && <Chip>{STATUS[r.status]}</Chip>}
                  {r.status === "new" && (
                    <Select aria-label={`Category of row ${r.rowNo}`} className="w-40" value={r.categoryId ?? ""} onChange={(e) => void patch([r.id], { categoryId: e.target.value || null })}>
                      <option value="">Uncategorised</option>
                      <CategoryOptions categories={look.categories} kind={r.amountMinor.startsWith("-") ? "expense" : "income"} />
                    </Select>
                  )}
                  <span className={cx("w-28 shrink-0 text-right tabular-nums", r.amountMinor.startsWith("-") ? "" : "text-success")}>{money(r.amountMinor, account.currency, { sign: true })}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between">
              <Button variant="ghost" onClick={discard}>Discard</Button>
              <Button onClick={commit} disabled={act.busy || !counts.new}>Add {counts.new ?? 0} entries</Button>
            </div>
          </section>
        )}

        {!!past.data?.items.length && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">Earlier imports</h2>
            <ul className="flex flex-col gap-1 text-sm">
              {past.data.items.map((b) => (
                <li key={b.id} className="flex justify-between gap-2">
                  <span>{b.fileName} · {look.accounts.find((a) => a.id === b.accountId)?.name ?? ""}</span>
                  <span className="text-muted">{b.status === "review" ? <button className="underline" onClick={async () => { const full = await act.run(() => api<ImportBatch>(`/api/v1/cashflow/imports/${b.id}`)); if (full) { setAccountId(full.accountId); setBatch(full); } }}>Continue review</button> : b.status === "committed" ? "Added" : "Discarded"} · {fmtDate(b.createdAt.slice(0, 10))}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </PrivacyProvider>
  );
}
