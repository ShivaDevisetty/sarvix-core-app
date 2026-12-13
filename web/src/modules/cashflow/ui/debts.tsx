"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { Debt, DebtList, DebtSchedule, PayoffPlan } from "@/contract/cashflow";
import { INTEREST_METHODS } from "@/contract/cashflow";
import { api, messageOf } from "@/lib/api-client";
import { Attachments } from "@/modules/files/ui/attachments";
import { Button, Dialog, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, Stat, Tabs, cx, fmtDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { Amount, CURRENCIES, CashflowNav, METHOD_LABEL, PrivacyProvider, money, parseMoney, typed, useLookups } from "./shared";
import { TxnForm } from "./txn-form";

export function DebtsView() {
  const search = useSearchParams();
  const look = useLookups();
  const { data, error, reload } = useLoad<DebtList>("/api/v1/cashflow/debts");
  const [tab, setTab] = useState<"open" | "closed">("open");
  const [openId, setOpenId] = useState<string | null>(search.get("debt"));
  const [edit, setEdit] = useState<Partial<Debt> | null>(null);
  const [repay, setRepay] = useState<Debt | null>(null);
  const [payoff, setPayoff] = useState(false);
  if (error || look.error) return <><CashflowNav /><ErrorNote error={error ?? look.error} /></>;
  if (!data || !look.ready || !look.profile) return <><CashflowNav /><p className="text-sm text-muted">Loading…</p></>;
  const open = data.items.find((d) => d.id === openId) ?? null;
  const setOpen = (d: Debt | null) => setOpenId(d?.id ?? null);
  const items = data.items.filter((d) => (tab === "open" ? d.status === "open" : d.status !== "open"));
  const groups = [
    { title: "Owed to you", items: items.filter((d) => d.direction === "lent") },
    { title: "You owe", items: items.filter((d) => d.direction === "borrowed") },
  ];

  return (
    <PrivacyProvider on={look.profile.privacyMode}>
      <div className="flex flex-col gap-5">
        <PageHead title="Debts and shared money" actions={<>
          <Button variant="secondary" onClick={() => setPayoff(true)} disabled={!data.items.some((d) => d.direction === "borrowed" && d.status === "open")}>Payoff plan</Button>
          <Button onClick={() => setEdit({ direction: "borrowed", currency: look.profile!.reportingCurrency, method: "none", startDate: todayLocal() })}>Add debt</Button>
        </>}>
          <CashflowNav />
        </PageHead>
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Owed to you" value={<Amount minor={data.owedToYouMinor} currency={data.currency} />} />
          <Stat label="You owe" value={<Amount minor={data.youOweMinor} currency={data.currency} />} />
        </div>
        <Tabs value={tab} onChange={setTab} options={[{ value: "open", label: "Open" }, { value: "closed", label: "Settled" }]} />
        {items.length === 0 ? <EmptyState>{tab === "open" ? "Nothing owed either way. Splits, loans and money lent show here." : "Nothing settled yet."}</EmptyState> : groups.map((g) => g.items.length > 0 && (
          <section key={g.title} className="flex flex-col gap-2">
            <h2 className="font-semibold">{g.title}</h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {g.items.map((d) => (
                <li key={d.id}>
                  <button className="flex w-full flex-col gap-1 rounded-xl border border-border bg-surface p-3 text-left hover:bg-surface-raised" onClick={() => setOpen(d)}>
                    <span className="flex justify-between gap-2 font-medium"><span>{d.counterparty}</span><Amount minor={d.totalDueMinor} currency={d.currency} /></span>
                    <span className="text-xs text-muted">
                      {METHOD_LABEL[d.method]}{d.ratePct ? ` · ${d.ratePct}%` : ""}
                      {BigInt(d.interestDueMinor) > 0n && <> · interest due {money(d.interestDueMinor, d.currency)}</>}
                      {d.dueDate && <> · due {fmtDate(d.dueDate)}</>}
                      {d.emiMinor && <> · EMI {money(d.emiMinor, d.currency)}</>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <Dialog open={!!open} title={open ? `${open.direction === "lent" ? "Owed by" : "Owed to"} ${open.counterparty}` : ""} onClose={() => setOpen(null)}>
        {open && <DebtDetail debt={open} onEdit={() => { setEdit(open); setOpen(null); }} onRepay={() => { setRepay(open); setOpen(null); }} onDone={() => { setOpen(null); void reload(); }} />}
      </Dialog>
      <Dialog open={!!edit} title={edit?.id ? "Edit debt" : "Add debt"} onClose={() => setEdit(null)}>
        {edit && <DebtForm debt={edit} look={look} onDone={() => { setEdit(null); void reload(); }} />}
      </Dialog>
      <Dialog open={!!repay} title="Record a repayment" onClose={() => setRepay(null)}>
        {repay && look.profile && <TxnForm profile={look.profile} accounts={look.accounts} categories={look.categories} defaults={{ type: "repayment", debtId: repay.id, accountId: look.accounts.find((a) => a.currency === repay.currency && !a.archived)?.id, amount: typed(repay.emiMinor ?? repay.totalDueMinor, repay.currency) }} onDone={() => { setRepay(null); void reload(); }} />}
      </Dialog>
      <Dialog open={payoff} title="Payoff plan" onClose={() => setPayoff(false)}>
        {payoff && <Payoff currency={data.currency} />}
      </Dialog>
    </PrivacyProvider>
  );
}

function DebtDetail({ debt, onEdit, onRepay, onDone }: { debt: Debt; onEdit: () => void; onRepay: () => void; onDone: () => void }) {
  const [extra, setExtra] = useState("");
  const [payment, setPayment] = useState<string | null>(null);
  const sched = useLoad<DebtSchedule>(`/api/v1/cashflow/debts/${debt.id}/schedule${payment ? `?payment=${payment}` : ""}`);
  const [draft, setDraft] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  const act = useAction();
  const base = sched.data?.paymentMinor ?? debt.emiMinor;
  const simulate = () => {
    const add = parseMoney(extra, debt.currency);
    setPayment(add && base ? (BigInt(base) + BigInt(add)).toString() : null);
  };
  return (
    <div className="flex flex-col gap-3 text-sm">
      <ErrorNote error={act.error ?? sched.error} />
      <dl className="grid grid-cols-2 gap-2">
        <div><dt className="text-xs text-muted">Principal left</dt><dd><Amount minor={debt.principalLeftMinor} currency={debt.currency} /></dd></div>
        <div><dt className="text-xs text-muted">Interest due</dt><dd><Amount minor={debt.interestDueMinor} currency={debt.currency} /></dd></div>
        <div><dt className="text-xs text-muted">Paid so far</dt><dd><Amount minor={debt.paidMinor} currency={debt.currency} /></dd></div>
        <div><dt className="text-xs text-muted">Interest paid</dt><dd><Amount minor={debt.interestPaidMinor} currency={debt.currency} /></dd></div>
      </dl>
      {debt.status === "open" && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={onRepay}>{debt.direction === "lent" ? "Record money received" : "Record a payment"}</Button>
          {debt.direction === "lent" && <Button variant="secondary" onClick={async () => { const r = await act.run(() => api<{ text: string }>(`/api/v1/cashflow/debts/${debt.id}/reminder`)); if (r) setDraft(r.text); }}>Reminder message</Button>}
          <Button variant="ghost" onClick={onEdit}>Edit</Button>
        </div>
      )}
      {draft && (
        <div className="flex flex-col gap-2 rounded-xl border border-border p-3">
          <p className="whitespace-pre-wrap">{draft}</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="min-h-9" onClick={() => navigator.clipboard.writeText(draft).catch(() => act.setError("Could not copy"))}>Copy</Button>
            {typeof navigator !== "undefined" && "share" in navigator && <Button variant="ghost" className="min-h-9" onClick={() => navigator.share({ text: draft }).catch(() => {})}>Share</Button>}
          </div>
          <p className="text-xs text-muted">Sarvix doesn&apos;t send it; you choose where to share it.</p>
        </div>
      )}
      {debt.payments.length > 0 && (
        <details>
          <summary className="cursor-pointer">Payments ({debt.payments.length})</summary>
          <ul className="mt-2 flex flex-col gap-1 text-xs">{debt.payments.map((p) => <li key={p.id}>{fmtDate(p.date)} · principal {money(p.principalMinor, debt.currency)} · interest {money(p.interestMinor, debt.currency)}{BigInt(p.feeMinor) > 0n ? ` · fee ${money(p.feeMinor, debt.currency)}` : ""}</li>)}</ul>
        </details>
      )}
      {sched.data && sched.data.rows.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">Schedule</h3>
          <p className="text-muted">
            {sched.data.payoffDate ? <>Paid off by {fmtDate(sched.data.payoffDate, { month: "long", year: "numeric" })}</> : "Not paid off within 50 years at this payment"}
            {" "}· total interest {money(sched.data.totalInterestMinor, debt.currency)}
          </p>
          {base && (
            <div className="flex items-end gap-2">
              <Field label={`Pay extra each month (${debt.currency})`}><Input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} /></Field>
              <Button variant="secondary" onClick={simulate}>See the difference</Button>
            </div>
          )}
          <div className="max-h-64 overflow-auto rounded-xl border border-border">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-surface"><tr className="text-left text-muted"><th className="p-1">#</th><th className="p-1">Date</th><th className="p-1 text-right">Payment</th><th className="p-1 text-right">Interest</th><th className="p-1 text-right">Principal</th><th className="p-1 text-right">Left</th></tr></thead>
              <tbody>{sched.data.rows.map((r) => (
                <tr key={r.n} className="border-t border-border tabular-nums"><td className="p-1">{r.n}</td><td className="p-1">{fmtDate(r.date, { month: "short", year: "2-digit" })}</td><td className="p-1 text-right">{money(r.paymentMinor, debt.currency)}</td><td className="p-1 text-right">{money(r.interestMinor, debt.currency)}</td><td className="p-1 text-right">{money(r.principalMinor, debt.currency)}</td><td className="p-1 text-right">{money(r.balanceMinor, debt.currency)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
      <Attachments module="debt" recordId={debt.id} />
      <div className="flex justify-between">
        <Button variant="ghost" onClick={() => setDel(true)}>Delete</Button>
        {debt.status === "open" && <Button variant="secondary" onClick={async () => (await act.run(() => api(`/api/v1/cashflow/debts/${debt.id}`, { method: "PATCH", body: { status: "written_off" } }))) && onDone()}>Write off</Button>}
      </div>
      <Confirm open={del} title="Delete this debt?" text="A debt with recorded payments can't be deleted; delete those payments first, or write it off." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/cashflow/debts/${debt.id}`, { method: "DELETE" }))) onDone();
      }} />
    </div>
  );
}

function DebtForm({ debt, look, onDone }: { debt: Partial<Debt>; look: ReturnType<typeof useLookups>; onDone: () => void }) {
  const c0 = debt.currency ?? look.profile!.reportingCurrency;
  const [f, setF] = useState({
    direction: debt.direction ?? "borrowed",
    counterparty: debt.counterparty ?? "",
    currency: c0,
    principal: typed(debt.principalMinor, c0),
    startDate: debt.startDate ?? todayLocal(),
    method: debt.method ?? "none",
    ratePct: debt.ratePct ?? "",
    compounding: debt.compounding ?? "monthly",
    fixed: typed(debt.fixedInterestMinor, c0),
    termMonths: debt.termMonths ? String(debt.termMonths) : "",
    dueDate: debt.dueDate ?? "",
    status: debt.status ?? "open",
    note: debt.note ?? "",
  });
  const act = useAction();
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const fromTxn = !!debt.sourceTxnId;
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const principalMinor = parseMoney(f.principal, f.currency);
      if (!principalMinor) return act.setError("Enter the amount.");
      const body: Record<string, unknown> = {
        counterparty: f.counterparty, method: f.method, ratePct: ["simple", "compound", "reducing"].includes(f.method) ? f.ratePct || null : null,
        compounding: f.method === "compound" ? f.compounding : null, fixedInterestMinor: f.method === "fixed" ? parseMoney(f.fixed, f.currency) : null,
        termMonths: f.termMonths ? Number(f.termMonths) : null, dueDate: f.dueDate || null, status: f.status, note: f.note || null,
      };
      if (!fromTxn) Object.assign(body, { direction: f.direction, currency: f.currency, principalMinor, startDate: f.startDate });
      try {
        act.setError(null);
        if (debt.id) await api(`/api/v1/cashflow/debts/${debt.id}`, { method: "PATCH", body });
        else await api("/api/v1/cashflow/debts", { method: "POST", body });
        onDone();
      } catch (err) {
        act.setError(messageOf(err));
      }
    }}>
      <ErrorNote error={act.error} />
      {!debt.id && <p className="text-xs text-muted">For a loan or money that changed hands before you started using Sarvix. To record new money lent or borrowed, add it as a transaction so your account balance moves too.</p>}
      {fromTxn && <p className="text-xs text-muted">Recorded with a transaction, so the amount and date stay as recorded.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Direction"><Select disabled={fromTxn} value={f.direction} onChange={(e) => set({ direction: e.target.value as typeof f.direction })}><option value="borrowed">I owe them</option><option value="lent">They owe me</option></Select></Field>
        <Field label="Who"><Input required value={f.counterparty} onChange={(e) => set({ counterparty: e.target.value })} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Currency"><Select disabled={fromTxn} value={f.currency} onChange={(e) => set({ currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Amount"><Input disabled={fromTxn} inputMode="decimal" required value={f.principal} onChange={(e) => set({ principal: e.target.value })} /></Field>
        <Field label="Since"><Input disabled={fromTxn} type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Interest"><Select value={f.method} onChange={(e) => set({ method: e.target.value as typeof f.method })}>{INTEREST_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select></Field>
        {["simple", "compound", "reducing"].includes(f.method) && <Field label="Yearly rate %"><Input inputMode="decimal" value={f.ratePct} onChange={(e) => set({ ratePct: e.target.value })} /></Field>}
        {f.method === "fixed" && <Field label="Fixed interest"><Input inputMode="decimal" value={f.fixed} onChange={(e) => set({ fixed: e.target.value })} /></Field>}
      </div>
      {f.method === "compound" && <Field label="Compounds"><Select value={f.compounding} onChange={(e) => set({ compounding: e.target.value as typeof f.compounding })}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></Select></Field>}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Term (months)" hint={f.method === "reducing" ? "Needed for the EMI" : undefined}><Input type="number" min={1} max={600} value={f.termMonths} onChange={(e) => set({ termMonths: e.target.value })} /></Field>
        <Field label="Due date" hint="A reminder goes on your calendar"><Input type="date" value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} /></Field>
      </div>
      {debt.id && <Field label="Status"><Select value={f.status} onChange={(e) => set({ status: e.target.value as typeof f.status })}><option value="open">Open</option><option value="settled">Settled</option><option value="written_off">Written off</option></Select></Field>}
      <Field label="Note"><Textarea value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}

function Payoff({ currency }: { currency: string }) {
  const [budget, setBudget] = useState("");
  const [plans, setPlans] = useState<PayoffPlan[] | null>(null);
  const act = useAction();
  return (
    <form className="flex flex-col gap-3 text-sm" onSubmit={async (e) => {
      e.preventDefault();
      const budgetMinor = parseMoney(budget, currency);
      if (!budgetMinor) return act.setError("Enter what you can pay each month.");
      const both = await act.run(() => Promise.all((["avalanche", "snowball"] as const).map((strategy) => api<PayoffPlan>("/api/v1/cashflow/debts/payoff", { method: "POST", body: { budgetMinor, strategy } }))));
      if (both) setPlans(both);
    }}>
      <ErrorNote error={act.error} />
      <Field label={`Paid towards debts each month (${currency})`} hint="Debts in other currencies are converted at today's rate"><Input inputMode="decimal" required value={budget} onChange={(e) => setBudget(e.target.value)} /></Field>
      <Button disabled={act.busy}>Compare</Button>
      {plans && (
        <div className="grid gap-2 sm:grid-cols-2">
          {plans.map((p) => {
            const best = plans.every((o) => o === p || (o.totalInterestMinor && p.totalInterestMinor && BigInt(p.totalInterestMinor) <= BigInt(o.totalInterestMinor)));
            return (
              <section key={p.strategy} className={cx("flex flex-col gap-1 rounded-xl border p-3", best ? "border-primary" : "border-border")}>
                <h3 className="font-semibold">{p.strategy === "avalanche" ? "Highest interest first" : "Smallest balance first"}</h3>
                {p.months == null ? <p className="text-danger">This payment doesn&apos;t cover the interest. Pay more each month.</p> : (
                  <>
                    <p>Debt-free by {fmtDate(p.debtFreeDate!, { month: "long", year: "numeric" })} ({p.months} months)</p>
                    <p className="text-muted">Interest {money(p.totalInterestMinor, p.currency)}</p>
                    <ol className="list-decimal pl-5 text-xs">{p.order.map((o) => <li key={o.id}>{o.counterparty}{o.paidOffMonth ? ` · month ${o.paidOffMonth}` : ""}</li>)}</ol>
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}
    </form>
  );
}
