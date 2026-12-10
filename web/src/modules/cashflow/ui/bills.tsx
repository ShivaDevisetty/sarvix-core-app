"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { Bill, BillList, BillOccurrence } from "@/contract/cashflow";
import { BILL_KINDS } from "@/contract/cashflow";
import { api } from "@/lib/api-client";
import { Attachments } from "@/modules/files/ui/attachments";
import { Button, Chip, Dialog, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, Stat, cx, fmtDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { Amount, CURRENCIES, CashflowNav, CategoryOptions, PrivacyProvider, money, parseMoney, typed, useLookups } from "./shared";

const KIND_LABEL: Record<string, string> = { bill: "Bill", subscription: "Subscription", recharge: "Recharge", tax: "Tax" };
const FREQ_LABEL: Record<string, string> = { weekly: "Weekly", monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly", once: "Once" };

export function BillsView() {
  const search = useSearchParams();
  const look = useLookups();
  const { data, error, reload } = useLoad<BillList>("/api/v1/cashflow/bills");
  const [edit, setEdit] = useState<Partial<Bill> | null>(null);
  const [pay, setPay] = useState<BillOccurrence | null>(null);
  const [move, setMove] = useState<BillOccurrence | null>(null);
  const act = useAction();
  const focus = search.get("bill");
  if (error || look.error) return <><CashflowNav /><ErrorNote error={error ?? look.error} /></>;
  if (!data || !look.ready || !look.profile) return <><CashflowNav /><p className="text-sm text-muted">Loading…</p></>;
  const live = data.items.filter((b) => !b.archived && b.status !== "cancelled");
  const subs = live.filter((b) => b.kind === "subscription");
  const trials = live.filter((b) => b.trialEnds && b.trialEnds >= todayLocal());
  const skip = async (o: BillOccurrence) => (await act.run(() => api(`/api/v1/cashflow/occurrences/${o.id}/skip`, { method: "POST" }))) && reload();

  return (
    <PrivacyProvider on={look.profile.privacyMode}>
      <div className="flex flex-col gap-5">
        <PageHead title="Bills and subscriptions" actions={<Button onClick={() => setEdit({ kind: "bill", frequency: "monthly", currency: look.profile!.reportingCurrency })}>Add bill</Button>}>
          <CashflowNav />
        </PageHead>
        <p className="text-sm text-muted">Sarvix reminds you and records what you paid. It never makes a payment for you.</p>
        <ErrorNote error={act.error} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="Each month, on average" value={<Amount minor={data.monthlyTotalMinor} currency={data.currency} />} />
          <Stat label="Subscriptions" value={subs.length} />
          <Stat label="Free trials ending" value={trials.length} sub={trials[0] ? `${trials[0].name} on ${fmtDate(trials[0].trialEnds!, { day: "numeric", month: "short" })}` : undefined} />
        </div>
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Coming up</h2>
          {data.timeline.length === 0 ? <EmptyState>No bills due in the next three months.</EmptyState> : (
            <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-surface">
              {data.timeline.map((o) => (
                <li key={o.id} className={cx("flex flex-wrap items-center justify-between gap-2 px-3 py-2", focus === o.billId && "bg-surface-raised")}>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{o.name} <span className="text-xs text-muted">{KIND_LABEL[o.kind]}</span></span>
                    <span className={cx("block text-xs", o.overdue ? "text-danger" : "text-muted")}>
                      {o.overdue ? "Overdue · " : ""}{fmtDate(o.dueDate)}{o.originalDue ? ` (moved from ${fmtDate(o.originalDue, { day: "numeric", month: "short" })})` : ""}
                      {o.status === "partial" && <> · {money(o.paidMinor, o.currency)} paid</>}
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    <Amount minor={o.expectedMinor} currency={o.currency} className="mr-2 text-sm" />
                    <Button variant="secondary" className="min-h-9" onClick={() => setPay(o)}>Mark paid</Button>
                    <Button variant="ghost" className="min-h-9" onClick={() => setMove(o)}>Move</Button>
                    <Button variant="ghost" className="min-h-9" onClick={() => skip(o)}>Skip</Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">All bills</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {data.items.filter((b) => !b.archived).map((b) => (
              <li key={b.id}>
                <button className={cx("flex w-full flex-col gap-1 rounded-xl border border-border bg-surface p-3 text-left hover:bg-surface-raised", focus === b.id && "ring-2 ring-primary")} onClick={() => setEdit(b)}>
                  <span className="flex justify-between gap-2 text-sm font-medium"><span>{b.name}</span><Amount minor={b.amountMinor ?? b.averagePaidMinor} currency={b.currency} /></span>
                  <span className="flex flex-wrap gap-1 text-xs text-muted">
                    <Chip>{KIND_LABEL[b.kind]}</Chip><Chip>{FREQ_LABEL[b.frequency]}</Chip>
                    {b.variable && <Chip>Varies</Chip>}
                    {b.status !== "active" && <Chip>{b.status === "paused" ? "Paused" : "Cancelled"}</Chip>}
                    {b.autoRecord && <Chip>Records itself</Chip>}
                  </span>
                  {b.prices.length > 1 && <span className="text-xs text-muted">Price changed from {money(b.prices[b.prices.length - 2].amountMinor, b.currency)} on {fmtDate(b.prices[b.prices.length - 1].from)}</span>}
                  {b.kind === "subscription" && b.lastUsedAt && <span className="text-xs text-muted">Last used {fmtDate(b.lastUsedAt)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <Dialog open={!!edit} title={edit?.id ? "Edit bill" : "Add bill"} onClose={() => setEdit(null)}>
        {edit && <BillForm bill={edit} look={look} onDone={() => { setEdit(null); void reload(); }} />}
      </Dialog>
      <Dialog open={!!pay} title={`Paid: ${pay?.name ?? ""}`} onClose={() => setPay(null)}>
        {pay && <PayForm occ={pay} look={look} defaultAccount={data.items.find((b) => b.id === pay.billId)?.accountId ?? null} onDone={() => { setPay(null); void reload(); }} />}
      </Dialog>
      <Dialog open={!!move} title="Move the due date" onClose={() => setMove(null)}>
        {move && <MoveForm occ={move} onDone={() => { setMove(null); void reload(); }} />}
      </Dialog>
    </PrivacyProvider>
  );
}

function BillForm({ bill, look, onDone }: { bill: Partial<Bill>; look: ReturnType<typeof useLookups>; onDone: () => void }) {
  const c0 = bill.currency ?? look.profile!.reportingCurrency;
  const [f, setF] = useState({
    name: bill.name ?? "",
    kind: bill.kind ?? "bill",
    currency: c0,
    amount: typed(bill.amountMinor, c0),
    variable: bill.variable ?? false,
    frequency: bill.frequency ?? "monthly",
    interval: String(bill.interval ?? 1),
    nextDue: bill.nextDue ?? todayLocal(),
    accountId: bill.accountId ?? "",
    categoryId: bill.categoryId ?? "",
    payee: bill.payee ?? "",
    status: bill.status ?? "active",
    trialEnds: bill.trialEnds ?? "",
    reminderDays: String(bill.reminderDays ?? 3),
    autoRecord: bill.autoRecord ?? false,
    lastUsedAt: bill.lastUsedAt ?? "",
    note: bill.note ?? "",
  });
  const [del, setDel] = useState(false);
  const act = useAction();
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountMinor = f.amount ? parseMoney(f.amount, f.currency) : null;
    if (!f.variable && !amountMinor) return act.setError("Enter the amount, or tick that it varies.");
    if (f.autoRecord && !f.accountId) return act.setError("Choose the account it is paid from to record it automatically.");
    const body = {
      name: f.name, kind: f.kind, currency: f.currency, amountMinor, variable: f.variable, frequency: f.frequency, interval: Number(f.interval) || 1,
      nextDue: f.nextDue, accountId: f.accountId || null, categoryId: f.categoryId || null, payee: f.payee || null, status: f.status,
      trialEnds: f.trialEnds || null, reminderDays: Number(f.reminderDays) || 0, autoRecord: f.autoRecord, lastUsedAt: f.lastUsedAt || null, note: f.note || null,
    };
    if (await act.run(() => (bill.id ? api(`/api/v1/cashflow/bills/${bill.id}`, { method: "PATCH", body }) : api("/api/v1/cashflow/bills", { method: "POST", body })))) onDone();
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={save}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name"><Input required value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Kind"><Select value={f.kind} onChange={(e) => set({ kind: e.target.value as typeof f.kind })}>{BILL_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Currency"><Select value={f.currency} onChange={(e) => set({ currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label={f.variable ? "Usual amount" : "Amount"}><Input inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
        <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={f.variable} onChange={(e) => set({ variable: e.target.checked })} /> Varies</label>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Repeats"><Select value={f.frequency} onChange={(e) => set({ frequency: e.target.value as typeof f.frequency })}>{Object.entries(FREQ_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {f.frequency !== "once" && <Field label="Every"><Input type="number" min={1} max={12} value={f.interval} onChange={(e) => set({ interval: e.target.value })} /></Field>}
        <Field label="Next due"><Input type="date" required value={f.nextDue} onChange={(e) => set({ nextDue: e.target.value })} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Paid from"><Select value={f.accountId} onChange={(e) => set({ accountId: e.target.value })}><option value="">—</option>{look.accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Category"><Select value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })}><option value="">Uncategorised</option><CategoryOptions categories={look.categories} kind="expense" /></Select></Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Remind me (days before)"><Input type="number" min={0} max={30} value={f.reminderDays} onChange={(e) => set({ reminderDays: e.target.value })} /></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => set({ status: e.target.value as typeof f.status })}><option value="active">Active</option><option value="paused">Paused</option><option value="cancelled">Cancelled</option></Select></Field>
      </div>
      {f.kind === "subscription" && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Free trial ends" hint="A reminder goes on your calendar"><Input type="date" value={f.trialEnds} onChange={(e) => set({ trialEnds: e.target.value })} /></Field>
          <Field label="Last used" hint="To spot ones you no longer use"><Input type="date" value={f.lastUsedAt} onChange={(e) => set({ lastUsedAt: e.target.value })} /></Field>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.autoRecord} onChange={(e) => set({ autoRecord: e.target.checked })} /> Record the payment automatically on the due date (for direct debits)</label>
      <Field label="Payee"><Input value={f.payee} onChange={(e) => set({ payee: e.target.value })} /></Field>
      <Field label="Note"><Textarea value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      {bill.id && <Attachments module="bill" recordId={bill.id} />}
      <div className="flex justify-between">
        {bill.id ? <Button type="button" variant="ghost" onClick={() => setDel(true)}>Delete</Button> : <span />}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title="Delete this bill?" text="A bill with recorded payments is archived instead, so the payments keep their link." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/cashflow/bills/${bill.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}

function PayForm({ occ, look, defaultAccount, onDone }: { occ: BillOccurrence; look: ReturnType<typeof useLookups>; defaultAccount: string | null; onDone: () => void }) {
  const left = occ.expectedMinor ? BigInt(occ.expectedMinor) - BigInt(occ.paidMinor) : null;
  const [date, setDate] = useState(todayLocal());
  const [amount, setAmount] = useState(left && left > 0n ? typed(left.toString(), occ.currency) : "");
  const [accountId, setAccountId] = useState(defaultAccount ?? look.accounts.find((a) => a.currency === occ.currency && !a.archived)?.id ?? "");
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const amountMinor = parseMoney(amount, occ.currency);
      if (!amountMinor) return act.setError("Enter what you paid.");
      if (await act.run(() => api(`/api/v1/cashflow/occurrences/${occ.id}/pay`, { method: "POST", body: { date, amountMinor, accountId: accountId || null } }))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <p className="text-sm text-muted">Records an expense. A smaller amount leaves the rest due.</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Paid on"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={`Amount (${occ.currency})`}><Input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      </div>
      <Field label="From account"><Select required value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Choose…</option>{look.accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</Select></Field>
      <div className="flex justify-end"><Button disabled={act.busy}>Record payment</Button></div>
    </form>
  );
}

function MoveForm({ occ, onDone }: { occ: BillOccurrence; onDone: () => void }) {
  const [date, setDate] = useState(occ.dueDate);
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (await act.run(() => api(`/api/v1/cashflow/occurrences/${occ.id}/reschedule`, { method: "POST", body: { dueDate: date } }))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <Field label="New due date" hint="Only this one moves; later dates stay"><Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <div className="flex justify-end"><Button disabled={act.busy}>Move</Button></div>
    </form>
  );
}
