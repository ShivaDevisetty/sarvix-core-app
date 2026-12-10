"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { Account, Reconciliation } from "@/contract/cashflow";
import { ACCOUNT_TYPES } from "@/contract/cashflow";
import { api } from "@/lib/api-client";
import { Button, Chip, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, todayLocal, useAction } from "@/modules/life/ui/kit";
import { ACCOUNT_LABEL, Amount, CURRENCIES, CashflowNav, PrivacyProvider, money, parseMoney, typed, useLookups } from "./shared";

export function AccountsView() {
  const search = useSearchParams();
  const look = useLookups();
  const [edit, setEdit] = useState<Partial<Account> | null>(search.get("new") ? {} : null);
  const [rec, setRec] = useState<Account | null>(null);
  if (look.error) return <><CashflowNav /><ErrorNote error={look.error} /></>;
  if (!look.ready || !look.profile) return <><CashflowNav /><p className="text-sm text-muted">Loading…</p></>;
  const live = look.accounts.filter((a) => !a.archived);
  const archived = look.accounts.filter((a) => a.archived);
  const total = live.reduce((s, a) => s + BigInt(a.reportingBalanceMinor ?? "0"), 0n);
  const cur = look.profile.reportingCurrency;

  return (
    <PrivacyProvider on={look.profile.privacyMode}>
      <div className="flex flex-col gap-4">
        <PageHead title="Accounts" actions={<Button onClick={() => setEdit({})}>Add account</Button>}>
          <CashflowNav />
        </PageHead>
        <p className="text-sm text-muted">Together <Amount minor={total} currency={cur} /> in {cur}. Balances are worked out from the opening balance and every entry, so they always match the history.</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {live.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{a.name}</p>
                  <p className="text-xs text-muted">{ACCOUNT_LABEL[a.type]} · {a.currency}{a.institution ? ` · ${a.institution}` : ""}</p>
                </div>
                <Amount minor={a.balanceMinor} currency={a.currency} className="text-lg font-semibold" tone />
              </div>
              {a.currency !== cur && a.reportingBalanceMinor && <p className="text-xs text-muted">≈ {money(a.reportingBalanceMinor, cur)}</p>}
              {a.type === "credit_card" && a.creditLimitMinor && <p className="text-xs text-muted">Limit {money(a.creditLimitMinor, a.currency)}{a.dueDay ? ` · due on the ${a.dueDay}` : ""}</p>}
              {BigInt(a.pendingMinor) !== 0n && <p className="text-xs text-muted">Pending {money(a.pendingMinor, a.currency)}</p>}
              <div className="flex flex-wrap gap-2">
                <Link href={`/cashflow/transactions?account=${a.id}`}><Button variant="secondary" className="min-h-9">{a.entries} entries</Button></Link>
                <Button variant="ghost" className="min-h-9" onClick={() => setRec(a)}>Reconcile</Button>
                <Button variant="ghost" className="min-h-9" onClick={() => setEdit(a)}>Edit</Button>
              </div>
            </li>
          ))}
        </ul>
        {archived.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm text-muted">Archived ({archived.length})</summary>
            <ul className="mt-2 flex flex-col gap-1 text-sm">{archived.map((a) => <li key={a.id}><button className="underline" onClick={() => setEdit(a)}>{a.name}</button> <Chip>{a.currency}</Chip></li>)}</ul>
          </details>
        )}
      </div>
      <Dialog open={!!edit} title={edit?.id ? "Edit account" : "Add account"} onClose={() => setEdit(null)}>
        {edit && <AccountForm account={edit} currency={cur} onDone={() => { setEdit(null); void look.reload(); }} />}
      </Dialog>
      <Dialog open={!!rec} title={`Reconcile ${rec?.name ?? ""}`} onClose={() => setRec(null)}>
        {rec && <Reconcile account={rec} />}
      </Dialog>
    </PrivacyProvider>
  );
}

function AccountForm({ account, currency, onDone }: { account: Partial<Account>; currency: string; onDone: () => void }) {
  const [f, setF] = useState({
    name: account.name ?? "",
    type: account.type ?? "bank",
    currency: account.currency ?? currency,
    opening: typed(account.openingMinor, account.currency ?? currency),
    negative: account.openingMinor?.startsWith("-") ?? false,
    limit: typed(account.creditLimitMinor, account.currency ?? currency),
    statementDay: account.statementDay ? String(account.statementDay) : "",
    dueDay: account.dueDay ? String(account.dueDay) : "",
    institution: account.institution ?? "",
    note: account.note ?? "",
    archived: account.archived ?? false,
  });
  const [del, setDel] = useState(false);
  const act = useAction();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const opening = f.opening.replace(/^-/, "") ? (parseMoney(f.opening.replace(/^-/, ""), f.currency) ?? "0") : "0";
    const body = {
      name: f.name,
      type: f.type,
      currency: f.currency,
      openingMinor: opening !== "0" && (f.negative || f.opening.startsWith("-")) ? `-${opening}` : opening,
      creditLimitMinor: f.type === "credit_card" ? parseMoney(f.limit, f.currency) : null,
      statementDay: f.statementDay ? Number(f.statementDay) : null,
      dueDay: f.dueDay ? Number(f.dueDay) : null,
      institution: f.institution || null,
      note: f.note || null,
      archived: f.archived,
    };
    const r = await act.run(() => (account.id ? api(`/api/v1/cashflow/accounts/${account.id}`, { method: "PATCH", body }) : api("/api/v1/cashflow/accounts", { method: "POST", body })));
    if (r) onDone();
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={save}>
      <ErrorNote error={act.error} />
      <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as typeof f.type })}>{ACCOUNT_TYPES.map((t) => <option key={t} value={t}>{ACCOUNT_LABEL[t]}</option>)}</Select></Field>
        <Field label="Currency" hint={account.entries ? "Fixed once it has entries" : undefined}><Select disabled={!!account.entries} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
      </div>
      <Field label="Opening balance" hint={f.type === "credit_card" ? "What you owed when you started: tick below" : "What was in it when you started tracking"}><Input inputMode="decimal" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value })} /></Field>
      <label className="-mt-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.negative} onChange={(e) => setF({ ...f, negative: e.target.checked })} /> Opening balance is owed (below zero)</label>
      {f.type === "credit_card" && (
        <div className="grid grid-cols-3 gap-2">
          <Field label="Credit limit"><Input inputMode="decimal" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} /></Field>
          <Field label="Statement day"><Input type="number" min={1} max={31} value={f.statementDay} onChange={(e) => setF({ ...f, statementDay: e.target.value })} /></Field>
          <Field label="Due day" hint="Reminders on the calendar"><Input type="number" min={1} max={31} value={f.dueDay} onChange={(e) => setF({ ...f, dueDay: e.target.value })} /></Field>
        </div>
      )}
      <Field label="Bank or provider"><Input value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} /></Field>
      <Field label="Note"><Textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      {account.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} /> Archived (hidden, history kept)</label>}
      <div className="flex justify-between">
        {account.id ? <Button type="button" variant="ghost" onClick={() => setDel(true)}>Delete</Button> : <span />}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title="Delete this account?" text="Only an account with no entries can be deleted. Archive it to keep its history." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/cashflow/accounts/${account.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}

function Reconcile({ account }: { account: Account }) {
  const [date, setDate] = useState(todayLocal());
  const [balance, setBalance] = useState("");
  const [negative, setNegative] = useState(false);
  const [r, setR] = useState<Reconciliation | null>(null);
  const act = useAction();
  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = parseMoney(balance, account.currency) ?? "0";
    const res = await act.run(() => api<Reconciliation>(`/api/v1/cashflow/accounts/${account.id}/reconcile`, { method: "POST", body: { date, statementMinor: negative && v !== "0" ? `-${v}` : v } }));
    if (res) setR(res);
  };
  const tick = async (ids: string[]) => {
    if (await act.run(() => api("/api/v1/cashflow/transactions/bulk", { method: "POST", body: { ids, action: "reconcile" } }))) setR(r && { ...r, unreconciled: r.unreconciled.filter((t) => !ids.includes(t.id)) });
  };
  return (
    <div className="flex flex-col gap-3">
      <ErrorNote error={act.error} />
      <form className="flex flex-col gap-3" onSubmit={check}>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Statement date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label={`Statement balance (${account.currency})`}><Input inputMode="decimal" required value={balance} onChange={(e) => setBalance(e.target.value)} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={negative} onChange={(e) => setNegative(e.target.checked)} /> Balance is owed (card or overdraft)</label>
        <Button disabled={act.busy}>Compare</Button>
      </form>
      {r && (
        <div className="flex flex-col gap-2 text-sm">
          <p>Sarvix: {money(r.computedMinor, account.currency)} · Statement: {money(r.statementMinor, account.currency)}</p>
          <p className={BigInt(r.differenceMinor) === 0n ? "text-success" : "text-danger"}>
            {BigInt(r.differenceMinor) === 0n ? "They match." : `Difference ${money(r.differenceMinor, account.currency, { sign: true })}: look for a missing or doubled entry.`}
          </p>
          {r.unreconciled.length > 0 && (
            <>
              <div className="flex items-center justify-between"><span>Not yet ticked off ({r.unreconciled.length})</span><Button variant="secondary" className="min-h-9" onClick={() => tick(r.unreconciled.map((t) => t.id))}>Tick all</Button></div>
              <ul className="max-h-64 divide-y divide-border overflow-auto rounded-xl border border-border">
                {r.unreconciled.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 px-2 py-1">
                    <span className="truncate">{t.date} · {t.payee ?? t.type}</span>
                    <span className="flex items-center gap-2">{money(t.amountMinor, t.currency)}<Button variant="ghost" className="min-h-8" onClick={() => tick([t.id])}>Tick</Button></span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
