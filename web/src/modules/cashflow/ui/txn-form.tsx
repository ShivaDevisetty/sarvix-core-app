"use client";

import { useMemo, useState } from "react";
import type { Account, BillList, Category, DebtList, FinanceProfile, Recipient, TxnCreated, TxnList, TxnType } from "@/contract/cashflow";
import { INTEREST_METHODS, TXN_LABELS, TXN_TYPES } from "@/contract/cashflow";
import { ApiCallError, api } from "@/lib/api-client";
import { allocate } from "@/lib/money";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { ErrorNote, fmtDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { CategoryOptions, METHOD_LABEL, money, parseMoney, typed } from "./shared";

type Line = { categoryId: string; amount: string };
type Person = { name: string; amount: string };

const HINT: Partial<Record<TxnType, string>> = {
  split: "Only your own share counts as spending. Everyone else's share is recorded as money lent to them.",
  transfer: "Moving money between your own accounts is neither income nor spending.",
  international: "To your own account abroad it stays in transit until you mark it received. To someone else it counts as money sent.",
  recurring: "Recorded now, then again on each repeat date.",
  bill: "Records the payment. Sarvix never moves money.",
  subscription: "Records the payment. Sarvix never moves money.",
  lent: "Not spending: it is tracked as money owed to you.",
  borrowed: "Not income: it is tracked as a debt.",
  repayment: "Only the interest part counts as spending (or income, when you are repaid).",
  refund: "Reduces spending in the purchase's category instead of counting as income.",
};

export type TxnDefaults = Partial<{ id: string; note: string; type: TxnType; accountId: string; amount: string; payee: string; categoryId: string; billOccurrenceId: string; debtId: string; tripId: string; date: string }>;

/**
 * One form for all 12 kinds of transaction. The fields shown follow the type;
 * the server turns each into the entries it needs.
 */
export function TxnForm({ profile, accounts, categories, defaults = {}, onDone }: { profile: FinanceProfile; accounts: Account[]; categories: Category[]; defaults?: TxnDefaults; onDone: (t: TxnCreated) => void }) {
  const live = accounts.filter((a) => !a.archived);
  const [type, setType] = useState<TxnType>(defaults.type ?? "expense");
  const [f, setF] = useState({
    date: defaults.date ?? todayLocal(),
    accountId: defaults.accountId ?? live[0]?.id ?? "",
    amount: defaults.amount ?? "",
    payee: defaults.payee ?? "",
    categoryId: defaults.categoryId ?? "",
    note: defaults.note ?? "",
    paymentMethod: "",
    tags: "",
    tax: "",
    rate: "",
    toAccountId: "",
    toAmount: "",
    transferRate: "",
    fee: "",
    recipientId: "",
    purpose: "",
    received: false,
    frequency: "monthly",
    interval: "1",
    until: "",
    billOccurrenceId: defaults.billOccurrenceId ?? "",
    counterparty: "",
    method: "none",
    ratePct: "",
    termMonths: "",
    dueDate: "",
    debtId: defaults.debtId ?? "",
    refundOfId: "",
  });
  const [lines, setLines] = useState<Line[]>([]);
  const [people, setPeople] = useState<Person[]>([{ name: "", amount: "" }]);
  const [askRate, setAskRate] = useState(false);
  const act = useAction();
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const account = live.find((a) => a.id === f.accountId);
  const cur = account?.currency ?? profile.reportingCurrency;
  const toAccount = live.find((a) => a.id === f.toAccountId);
  const needs = {
    bills: type === "bill" || type === "subscription",
    debts: type === "repayment",
    recipients: type === "international",
    purchases: type === "refund",
  };
  const bills = useLoad<BillList>(needs.bills ? "/api/v1/cashflow/bills" : null);
  const debts = useLoad<DebtList>(needs.debts ? "/api/v1/cashflow/debts" : null);
  const recipients = useLoad<{ items: Recipient[] }>(needs.recipients ? "/api/v1/cashflow/recipients" : null);
  const purchases = useLoad<TxnList>(needs.purchases ? "/api/v1/cashflow/transactions?type=expense&limit=50" : null);
  const due = (bills.data?.timeline ?? []).filter((o) => (type === "subscription" ? o.kind === "subscription" : o.kind !== "subscription"));
  const openDebts = (debts.data?.items ?? []).filter((d) => d.status === "open");

  const amountMinor = parseMoney(f.amount, cur);
  const shareTotal = people.reduce((a, p) => a + BigInt(parseMoney(p.amount, cur) ?? "0"), 0n);
  const catKind = type === "income" || (type === "repayment" && openDebts.find((d) => d.id === f.debtId)?.direction === "lent") ? "income" : "expense";
  const showCategory = !["transfer", "lent", "borrowed", "bill", "subscription"].includes(type) && !(type === "international" && f.toAccountId);
  const canSplitLines = ["expense", "income", "recurring", "split"].includes(type);

  const splitEqually = () => {
    if (!amountMinor) return;
    const n = people.length + 1;
    const parts = allocate(BigInt(amountMinor), Array(n).fill(1));
    setPeople(people.map((p, i) => ({ ...p, amount: typed(parts[i + 1].toString(), cur) })));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amountMinor) return act.setError("Enter an amount greater than zero.");
    const body: Record<string, unknown> = {
      type,
      date: f.date,
      accountId: f.accountId,
      amountMinor,
      payee: f.payee || null,
      note: f.note || null,
      paymentMethod: f.paymentMethod || null,
      tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
      ...(defaults.tripId ? { tripId: defaults.tripId } : {}),
      ...(defaults.id ? { id: defaults.id } : {}),
    };
    if (showCategory && f.categoryId) body.categoryId = f.categoryId;
    if (f.tax) body.taxMinor = parseMoney(f.tax, cur);
    if (f.rate) body.rate = f.rate;
    if (canSplitLines && lines.length) {
      const parsed = lines.map((l) => ({ kind: "split", categoryId: l.categoryId || null, amountMinor: parseMoney(l.amount, cur) }));
      if (parsed.some((l) => !l.amountMinor)) return act.setError("Each category part needs an amount.");
      body.lines = parsed;
    }
    if (type === "split") {
      const ps = people.filter((p) => p.name.trim());
      if (!ps.length) return act.setError("Add who shares this.");
      body.participants = ps.map((p) => ({ name: p.name.trim(), amountMinor: parseMoney(p.amount, cur) ?? "0" }));
    }
    if (type === "transfer" || type === "international") {
      if (f.toAccountId) body.toAccountId = f.toAccountId;
      if (f.toAmount && toAccount) body.toAmountMinor = parseMoney(f.toAmount, toAccount.currency);
      if (f.transferRate) body.transferRate = f.transferRate;
      if (f.fee) body.feeMinor = parseMoney(f.fee, cur);
      if (f.recipientId) body.recipientId = f.recipientId;
      if (f.purpose) body.purpose = f.purpose;
      body.received = f.received;
    }
    if (type === "recurring") body.repeat = { frequency: f.frequency, interval: Number(f.interval) || 1, until: f.until || null };
    if (needs.bills) body.billOccurrenceId = f.billOccurrenceId || null;
    if (type === "lent" || type === "borrowed") {
      body.counterparty = f.counterparty || f.payee || null;
      body.debt = {
        method: f.method,
        ratePct: f.method === "none" || f.method === "fixed" ? null : f.ratePct || null,
        termMonths: f.termMonths ? Number(f.termMonths) : null,
        dueDate: f.dueDate || null,
        ...(f.method === "fixed" && f.ratePct ? { fixedInterestMinor: parseMoney(f.ratePct, cur) } : {}),
      };
    }
    if (type === "repayment") body.debtId = f.debtId || null;
    if (type === "refund" && f.refundOfId) body.refundOfId = f.refundOfId;
    try {
      act.setError(null);
      const t = await api<TxnCreated>("/api/v1/cashflow/transactions", { method: "POST", body });
      onDone(t);
    } catch (err) {
      if (err instanceof ApiCallError && err.code === "rate_needed") setAskRate(true);
      act.setError(err instanceof ApiCallError && err.code === "duplicate" ? "This is already in Cashflow." : err instanceof Error ? err.message : "Could not save");
    }
  };

  const debtTerms = useMemo(() => type === "lent" || type === "borrowed", [type]);

  if (!live.length) return <p className="text-sm text-muted">Add an account first (Cashflow › Accounts).</p>;

  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <ErrorNote error={act.error} />
      <Field label="Type">
        <Select value={type} onChange={(e) => setType(e.target.value as TxnType)}>
          {TXN_TYPES.map((t) => <option key={t} value={t}>{TXN_LABELS[t]}</option>)}
        </Select>
      </Field>
      {HINT[type] && <p className="-mt-1 text-xs text-muted">{HINT[type]}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date"><Input type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label={`Amount (${cur})`}><Input inputMode="decimal" required autoFocus value={f.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="0.00" /></Field>
      </div>
      <Field label={type === "income" || type === "refund" || type === "borrowed" ? "Into account" : type === "transfer" || type === "international" ? "From account" : "Account"}>
        <Select value={f.accountId} onChange={(e) => set({ accountId: e.target.value })}>
          {live.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
        </Select>
      </Field>

      {(type === "transfer" || type === "international") && (
        <>
          <Field label={type === "international" ? "To your own account (leave empty when sending to someone)" : "To account"}>
            <Select value={f.toAccountId} onChange={(e) => set({ toAccountId: e.target.value })} required={type === "transfer"}>
              <option value="">{type === "international" ? "Someone else" : "Choose…"}</option>
              {live.filter((a) => a.id !== f.accountId).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
            </Select>
          </Field>
          {toAccount && toAccount.currency !== cur && (
            <div className="grid grid-cols-2 gap-2">
              <Field label={`Amount received (${toAccount.currency})`} hint="Or give the rate"><Input inputMode="decimal" value={f.toAmount} onChange={(e) => set({ toAmount: e.target.value })} /></Field>
              <Field label={`Rate ${cur} → ${toAccount.currency}`} hint="Empty uses the day's rate"><Input inputMode="decimal" value={f.transferRate} onChange={(e) => set({ transferRate: e.target.value })} /></Field>
            </div>
          )}
          <Field label={`Fee (${cur})`} hint="Counted as spending"><Input inputMode="decimal" value={f.fee} onChange={(e) => set({ fee: e.target.value })} /></Field>
          {type === "international" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Recipient">
                  <Select value={f.recipientId} onChange={(e) => set({ recipientId: e.target.value })}>
                    <option value="">—</option>
                    {(recipients.data?.items ?? []).filter((r) => !r.archived).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </Select>
                </Field>
                <Field label="Purpose"><Input value={f.purpose} onChange={(e) => set({ purpose: e.target.value })} placeholder="Family support" /></Field>
              </div>
              {f.toAccountId && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.received} onChange={(e) => set({ received: e.target.checked })} /> Already received</label>}
            </>
          )}
        </>
      )}

      {needs.bills && (
        <Field label="Bill due">
          <Select required value={f.billOccurrenceId} onChange={(e) => {
            const o = due.find((x) => x.id === e.target.value);
            const left = o?.expectedMinor ? BigInt(o.expectedMinor) - BigInt(o.paidMinor) : null;
            set({ billOccurrenceId: e.target.value, ...(o && left && left > 0n && !f.amount ? { amount: typed(left.toString(), o.currency) } : {}) });
          }}>
            <option value="">Choose…</option>
            {due.map((o) => <option key={o.id} value={o.id}>{o.name} · {fmtDate(o.dueDate)} · {money(o.expectedMinor, o.currency)}</option>)}
          </Select>
        </Field>
      )}
      {needs.bills && !due.length && bills.data && <p className="-mt-2 text-xs text-muted">Nothing due. Add bills in Cashflow › Bills.</p>}

      {type === "repayment" && (
        <Field label="Debt" hint="Pay from an account in the debt's currency">
          <Select required value={f.debtId} onChange={(e) => set({ debtId: e.target.value })}>
            <option value="">Choose…</option>
            {openDebts.map((d) => <option key={d.id} value={d.id}>{d.direction === "lent" ? `${d.counterparty} owes you` : `You owe ${d.counterparty}`} · {money(d.totalDueMinor, d.currency)}</option>)}
          </Select>
        </Field>
      )}

      {type === "refund" && (
        <Field label="Refund of" hint="Optional; the refund then reduces that purchase's category">
          <Select value={f.refundOfId} onChange={(e) => set({ refundOfId: e.target.value })}>
            <option value="">—</option>
            {(purchases.data?.items ?? []).filter((t) => t.role === "main").map((t) => <option key={t.id} value={t.id}>{fmtDate(t.date)} · {t.payee ?? "Purchase"} · {money(t.amountMinor.replace("-", ""), t.currency)}</option>)}
          </Select>
        </Field>
      )}

      {debtTerms && (
        <>
          <Field label={type === "lent" ? "Lent to" : "Borrowed from"}><Input required value={f.counterparty} onChange={(e) => set({ counterparty: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Interest"><Select value={f.method} onChange={(e) => set({ method: e.target.value })}>{INTEREST_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select></Field>
            {f.method !== "none" && <Field label={f.method === "fixed" ? `Fixed interest (${cur})` : "Yearly rate %"}><Input inputMode="decimal" value={f.ratePct} onChange={(e) => set({ ratePct: e.target.value })} /></Field>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Term (months)"><Input type="number" min={1} max={600} value={f.termMonths} onChange={(e) => set({ termMonths: e.target.value })} /></Field>
            <Field label="Due date"><Input type="date" value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} /></Field>
          </div>
        </>
      )}

      {type === "split" && (
        <fieldset className="flex flex-col gap-2 rounded-xl border border-border p-3">
          <legend className="px-1 text-sm">Shared with</legend>
          {people.map((p, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label={`Person ${i + 1}`} placeholder="Name" value={p.name} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <Input aria-label={`Share of person ${i + 1}`} inputMode="decimal" placeholder="Their share" value={p.amount} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <Button type="button" variant="ghost" aria-label="Remove" onClick={() => setPeople(people.filter((_, j) => j !== i))}>×</Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Button type="button" variant="secondary" onClick={() => setPeople([...people, { name: "", amount: "" }])}>Add person</Button>
            <Button type="button" variant="ghost" onClick={splitEqually}>Split equally</Button>
            {amountMinor && <span className="text-muted">Your share: {money(BigInt(amountMinor) - shareTotal, cur)}</span>}
          </div>
        </fieldset>
      )}

      {type === "recurring" && (
        <div className="grid grid-cols-3 gap-2">
          <Field label="Repeats"><Select value={f.frequency} onChange={(e) => set({ frequency: e.target.value })}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></Select></Field>
          <Field label="Every"><Input type="number" min={1} max={12} value={f.interval} onChange={(e) => set({ interval: e.target.value })} /></Field>
          <Field label="Until"><Input type="date" value={f.until} onChange={(e) => set({ until: e.target.value })} /></Field>
        </div>
      )}

      {!debtTerms && type !== "repayment" && <Field label={type === "income" ? "From" : "Payee"}><Input value={f.payee} onChange={(e) => set({ payee: e.target.value })} /></Field>}
      {showCategory && !lines.length && (
        <Field label="Category">
          <Select value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">{type === "refund" ? "Same as the purchase" : "Uncategorised"}</option>
            <CategoryOptions categories={categories} kind={catKind} />
          </Select>
        </Field>
      )}
      {canSplitLines && (
        <fieldset className="flex flex-col gap-2">
          {lines.map((l, i) => (
            <div key={i} className="flex gap-2">
              <Select aria-label={`Category of part ${i + 1}`} value={l.categoryId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, categoryId: e.target.value } : x)))}>
                <option value="">Uncategorised</option>
                <CategoryOptions categories={categories} kind={catKind} />
              </Select>
              <Input aria-label={`Amount of part ${i + 1}`} inputMode="decimal" placeholder="0.00" value={l.amount} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <Button type="button" variant="ghost" aria-label="Remove part" onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</Button>
            </div>
          ))}
          <div>
            <Button type="button" variant="ghost" onClick={() => setLines([...lines, { categoryId: "", amount: "" }])}>{lines.length ? "Add another category" : "Split across categories"}</Button>
          </div>
        </fieldset>
      )}

      <details className="rounded-xl border border-border p-3 text-sm">
        <summary className="cursor-pointer">More</summary>
        <div className="mt-3 flex flex-col gap-3">
          <Field label="Payment method">
            <Select value={f.paymentMethod} onChange={(e) => set({ paymentMethod: e.target.value })}>
              <option value="">—</option>
              {profile.paymentMethods.map((m) => <option key={m}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Tags" hint="Separate with commas"><Input value={f.tags} onChange={(e) => set({ tags: e.target.value })} /></Field>
          {profile.taxTracking && <Field label={`Tax included (${cur})`}><Input inputMode="decimal" value={f.tax} onChange={(e) => set({ tax: e.target.value })} /></Field>}
          {(askRate || cur !== profile.reportingCurrency) && (
            <Field label={`Rate ${cur} → ${profile.reportingCurrency}`} hint="Empty uses the day's rate"><Input inputMode="decimal" value={f.rate} onChange={(e) => set({ rate: e.target.value })} /></Field>
          )}
          <Field label="Note"><Textarea value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        </div>
      </details>
      {askRate && <p className="text-sm">There is no exchange rate for this day yet. Enter one under More, or add a manual rate in Settings.</p>}
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}
