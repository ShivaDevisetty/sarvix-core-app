"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { Account, Category, FinanceProfile, Overview, Txn, TxnCreated } from "@/contract/cashflow";
import { TXN_LABELS } from "@/contract/cashflow";
import { api } from "@/lib/api-client";
import { Alert, Button, Dialog, EmptyState, Field, Select } from "@/components/ui";
import { ErrorNote, PageHead, Stat, cx, fmtDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { Amount, CashflowNav, CategoryOptions, PrivacyProvider, catName, money, parseMoney, useLookups } from "./shared";
import { TxnForm, type TxnDefaults } from "./txn-form";

export function CashflowOverviewView() {
  const search = useSearchParams();
  const { data, error, reload } = useLoad<Overview>("/api/v1/cashflow/overview");
  const look = useLookups();
  const [add, setAdd] = useState<TxnDefaults | null>(search.get("add") === "expense" ? { type: "expense" } : null);
  const [quick, setQuick] = useState(search.get("quick") === "1");

  if (error || look.error) return <><CashflowNav /><ErrorNote error={error ?? look.error} /></>;
  if (!data || !look.ready || !look.profile) return <><CashflowNav /><p className="text-sm text-muted">Loading…</p></>;
  const cur = data.currency;
  const done = () => {
    setAdd(null);
    setQuick(false);
    void reload();
    void look.reload();
  };

  return (
    <PrivacyProvider on={data.privacyMode}>
      <div className="flex flex-col gap-5">
        <PageHead title="Cashflow" actions={<>
          <Button variant="secondary" onClick={() => setQuick(true)}>Quick expense</Button>
          <Button onClick={() => setAdd({})}>Add transaction</Button>
        </>}>
          <CashflowNav />
        </PageHead>
        {data.accounts === 0 ? (
          <EmptyState>
            <p>Start by adding the accounts you use: bank, cash, cards and wallets, each in its own currency.</p>
            <Link href="/cashflow/accounts?new=1" className="font-medium text-primary hover:underline">Add an account</Link>
          </EmptyState>
        ) : (
          <>
            {data.missingRates.length > 0 && (
              <Alert>No exchange rate yet for {data.missingRates.join(", ")}. Those amounts are left out of totals until you <Link className="font-medium text-primary hover:underline" href="/cashflow/settings#rates">add a rate</Link>.</Alert>
            )}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label={`Spent in ${fmtDate(data.month.start, { month: "long" })}`} value={<Amount minor={data.month.expense} currency={cur} />} href="/cashflow/insights" />
              <Stat label="Income" value={<Amount minor={data.month.income} currency={cur} />} sub={<>Net <Amount minor={data.month.net} currency={cur} sign /></>} />
              <Stat label="Safe to spend" value={<Amount minor={data.safeToSpend.safeMinor} currency={cur} tone />} sub={<>About <Amount minor={data.safeToSpend.dailyMinor} currency={cur} /> a day until {fmtDate(data.safeToSpend.until, { day: "numeric", month: "short" })}</>} />
              <Stat label="Cash and bank" value={<Amount minor={data.cashMinor} currency={cur} />} sub={<>{BigInt(data.cardsMinor) < 0n && <>Cards <Amount minor={data.cardsMinor} currency={cur} /></>}{BigInt(data.inTransitMinor) > 0n && <> · In transit <Amount minor={data.inTransitMinor} currency={cur} /></>}</>} href="/cashflow/accounts" />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <section className="flex flex-col gap-2 card p-4">
                <div className="flex items-center justify-between"><h2 className="font-semibold">Bills due soon</h2><Link className="text-sm font-medium text-primary hover:underline" href="/cashflow/bills">All bills</Link></div>
                {data.billsDue.length === 0 ? <p className="text-sm text-muted">Nothing due in the next two weeks.</p> : (
                  <ul className="flex flex-col divide-y divide-border">
                    {data.billsDue.map((o) => (
                      <li key={o.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                        <span>{o.name} <span className={cx("text-xs", o.overdue ? "text-danger" : "text-muted")}>{o.overdue ? "Overdue · " : ""}{fmtDate(o.dueDate, { day: "numeric", month: "short" })}</span></span>
                        <span className="flex items-center gap-2"><Amount minor={o.expectedMinor} currency={o.currency} /><Button variant="secondary" className="min-h-9" onClick={() => setAdd({ type: o.kind === "subscription" ? "subscription" : "bill", billOccurrenceId: o.id })}>Paid</Button></span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="flex flex-col gap-3 card p-4">
                <div className="flex items-center justify-between"><h2 className="font-semibold">Budgets</h2><Link className="text-sm font-medium text-primary hover:underline" href="/cashflow/budgets">All budgets</Link></div>
                {data.budgets.length === 0 ? <p className="text-sm text-muted">No budgets yet.</p> : data.budgets.map((b) => (
                  <BudgetMeter key={b.id} name={b.name} pct={b.pct} remaining={b.remainingMinor} currency={b.currency} />
                ))}
              </section>
            </div>
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Recent</h2><Link className="text-sm font-medium text-primary hover:underline" href="/cashflow/transactions">All transactions</Link></div>
              <TxnRows txns={data.recent} categories={look.categories} accounts={look.accounts} />
            </section>
          </>
        )}
      </div>
      <Dialog open={!!add} title="Add transaction" onClose={() => setAdd(null)}>
        {add && <TxnForm profile={look.profile} accounts={look.accounts} categories={look.categories} defaults={add} onDone={done} />}
      </Dialog>
      <Dialog open={quick} title="Quick expense" onClose={() => setQuick(false)}>
        {quick && <QuickExpense profile={look.profile} accounts={look.accounts} categories={look.categories} onDone={done} />}
      </Dialog>
    </PrivacyProvider>
  );
}

export function BudgetMeter({ name, pct, remaining, currency }: { name: string; pct: number; remaining: string; currency: string }) {
  const over = BigInt(remaining) < 0n;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm">
        <span>{name}</span>
        <span className={cx("text-muted", over && "text-danger")}>{pct}% · {over ? <>over by <Amount minor={remaining.replace("-", "")} currency={currency} /></> : <><Amount minor={remaining} currency={currency} /> left</>}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-raised" role="progressbar" aria-label={name} aria-valuenow={Math.min(pct, 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cx("h-full rounded-full", over ? "bg-danger" : pct >= 80 ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
    </div>
  );
}


/** A list of entries; amounts show in each account's own currency. */
export function TxnRows({ txns, categories, accounts, onOpen, selected, onSelect }: { txns: Txn[]; categories: Category[]; accounts: Account[]; onOpen?: (t: Txn) => void; selected?: Set<string>; onSelect?: (id: string) => void }) {
  if (!txns.length) return <p className="text-sm text-muted">Nothing here yet.</p>;
  const acc = (id: string) => accounts.find((a) => a.id === id)?.name ?? "";
  const label = (t: Txn) => {
    if (t.role === "fee") return "Transfer fee";
    if (t.role === "out") return `${TXN_LABELS[t.type as "transfer"]} out`;
    if (t.role === "in") return `${TXN_LABELS[t.type as "transfer"]} in`;
    return t.payee ?? TXN_LABELS[t.type as "expense"];
  };
  return (
    <ul className="flex flex-col divide-y divide-border card">
      {txns.map((t) => (
        <li key={t.id} className="flex items-center gap-3 px-3 py-2">
          {onSelect && <input type="checkbox" aria-label={`Select ${label(t)}`} checked={selected?.has(t.id) ?? false} onChange={() => onSelect(t.id)} />}
          <button type="button" className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left" onClick={() => onOpen?.(t)} disabled={!onOpen}>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{label(t)}</span>
              <span className="block truncate text-xs text-muted">
                {fmtDate(t.date, { day: "numeric", month: "short" })} · {acc(t.accountId)}
                {t.role === "main" && t.type !== "transfer" && ` · ${catName(categories, t.categoryId)}`}
                {t.status === "in_transit" && " · In transit"}
                {t.status === "pending" && " · Pending"}
                {t.tags.length > 0 && ` · ${t.tags.map((x) => `#${x}`).join(" ")}`}
              </span>
            </span>
            <span className="shrink-0 text-right text-sm">
              <Amount minor={t.amountMinor} currency={t.currency} sign tone />
              {t.personalMinor && <span className="block text-xs text-muted">Yours <Amount minor={t.personalMinor} currency={t.currency} /></span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"];

/** Fast entry: a keypad, the last-used account and saved favourites. */
export function QuickExpense({ profile, accounts, categories, onDone }: { profile: FinanceProfile; accounts: Account[]; categories: Category[]; onDone: (t: TxnCreated) => void }) {
  const live = accounts.filter((a) => !a.archived);
  const [text, setText] = useState("");
  const [accountId, setAccountId] = useState(() => (typeof localStorage !== "undefined" && localStorage.getItem("cashflow.lastAccount")) || live[0]?.id || "");
  const [categoryId, setCategoryId] = useState("");
  const [payee, setPayee] = useState("");
  const act = useAction();
  const account = live.find((a) => a.id === accountId) ?? live[0];
  const press = (k: string) => setText((t) => (k === "⌫" ? t.slice(0, -1) : k === "." && t.includes(".") ? t : `${t}${k}`.slice(0, 15)));
  const save = async (extra: { amountMinor?: string | null; categoryId?: string | null; payee?: string | null; accountId?: string | null } = {}) => {
    const acc = live.find((a) => a.id === (extra.accountId ?? accountId)) ?? account;
    const amountMinor = extra.amountMinor ?? parseMoney(text, acc.currency);
    if (!amountMinor) return act.setError("Enter an amount.");
    const t = await act.run(() => api<TxnCreated>("/api/v1/cashflow/transactions", { method: "POST", body: { type: "expense", date: todayLocal(), accountId: acc.id, amountMinor, categoryId: (extra.categoryId ?? categoryId) || null, payee: (extra.payee ?? payee) || null } }));
    if (t) {
      localStorage.setItem("cashflow.lastAccount", acc.id);
      onDone(t);
    }
  };
  if (!account) return <p className="text-sm text-muted">Add an account first.</p>;
  return (
    <div className="flex flex-col gap-3">
      <ErrorNote error={act.error} />
      {profile.favourites.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Favourites">
          {profile.favourites.map((f) => (
            <Button key={f.id} variant="secondary" className="min-h-9" disabled={act.busy} onClick={() => (f.amountMinor ? save({ amountMinor: f.amountMinor, categoryId: f.categoryId, payee: f.payee ?? f.name, accountId: f.accountId }) : (setCategoryId(f.categoryId ?? ""), setPayee(f.payee ?? f.name)))}>
              {f.name}{f.amountMinor ? ` · ${money(f.amountMinor, account.currency)}` : ""}
            </Button>
          ))}
        </div>
      )}
      <output className="rounded-xl bg-surface-raised p-3 text-right text-3xl font-semibold tabular-nums" aria-live="polite">{text || "0"} <span className="text-base text-muted">{account.currency}</span></output>
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((k) => <Button key={k} type="button" variant="secondary" className="min-h-12 text-lg" onClick={() => press(k)} aria-label={k === "⌫" ? "Delete digit" : k}>{k}</Button>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Account"><Select value={account.id} onChange={(e) => setAccountId(e.target.value)}>{live.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Category"><Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}><option value="">Uncategorised</option><CategoryOptions categories={categories} kind="expense" /></Select></Field>
      </div>
      {payee && <p className="text-sm text-muted">Payee: {payee}</p>}
      <Button disabled={act.busy} onClick={() => save()}>Save expense</Button>
    </div>
  );
}
