"use client";

import { useState } from "react";
import type { BudgetStatus, Fund, PaySchedule } from "@/contract/cashflow";
import { api } from "@/lib/api-client";
import { Button, Dialog, EmptyState, Field, Input, Select } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, Stat, cx, fmtDate, useAction, useLoad } from "@/modules/life/ui/kit";
import { BudgetMeter } from "./overview";
import { Amount, CURRENCIES, CashflowNav, CategoryOptions, PrivacyProvider, catName, money, parseMoney, typed, useLookups } from "./shared";

type SafeOut = { currency: string; availableMinor: string; billsDueMinor: string; fundsDueMinor: string; until: string; safeMinor: string; dailyMinor: string };
type ForecastOut = { currency: string; months: Array<{ month: string; income: string; bills: string; spending: string; net: string }> };

export function BudgetsView() {
  const look = useLookups();
  const budgets = useLoad<{ items: BudgetStatus[] }>("/api/v1/cashflow/budgets");
  const safe = useLoad<SafeOut>("/api/v1/cashflow/safe-to-spend");
  const forecast = useLoad<ForecastOut>("/api/v1/cashflow/forecast");
  const funds = useLoad<{ items: Fund[] }>("/api/v1/cashflow/funds");
  const pays = useLoad<{ items: PaySchedule[] }>("/api/v1/cashflow/pay-schedules");
  const [edit, setEdit] = useState<BudgetStatus["budget"] | "new" | null>(null);
  const [move, setMove] = useState<BudgetStatus | null>(null);
  const [fund, setFund] = useState<Partial<Fund> | null>(null);
  const [pay, setPay] = useState<Partial<PaySchedule> | null>(null);
  const [afford, setAfford] = useState(false);
  if (look.error || budgets.error) return <><CashflowNav /><ErrorNote error={look.error ?? budgets.error} /></>;
  if (!look.ready || !look.profile || !budgets.data) return <><CashflowNav /><p className="text-sm text-muted">Loading…</p></>;
  const cur = look.profile.reportingCurrency;
  const reloadAll = () => Promise.all([budgets.reload(), safe.reload(), forecast.reload(), funds.reload(), pays.reload()]);

  return (
    <PrivacyProvider on={look.profile.privacyMode}>
      <div className="flex flex-col gap-5">
        <PageHead title="Budgets and planning" actions={<>
          <Button variant="secondary" onClick={() => setAfford(true)}>Can I afford it?</Button>
          <Button onClick={() => setEdit("new")}>New budget</Button>
        </>}>
          <CashflowNav />
        </PageHead>
        {safe.data && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Safe to spend" value={<Amount minor={safe.data.safeMinor} currency={safe.data.currency} tone />} sub={<>until {fmtDate(safe.data.until, { day: "numeric", month: "short" })}</>} />
            <Stat label="Per day" value={<Amount minor={safe.data.dailyMinor} currency={safe.data.currency} />} />
            <Stat label="Cash available" value={<Amount minor={safe.data.availableMinor} currency={safe.data.currency} />} />
            <Stat label="Set aside" value={<Amount minor={(BigInt(safe.data.billsDueMinor) + BigInt(safe.data.fundsDueMinor)).toString()} currency={safe.data.currency} />} sub="Bills due and savings" />
          </div>
        )}
        {budgets.data.items.length === 0 ? (
          <EmptyState>No budgets yet. A budget sets a limit per category for each month, week or event.</EmptyState>
        ) : budgets.data.items.map((st) => (
          <section key={st.budget.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">{st.budget.name}</h2>
                <p className="text-xs text-muted">{fmtDate(st.period.start)} – {fmtDate(st.period.end)}{st.budget.carryForward ? " · unspent carries forward" : ""}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" className="min-h-9" onClick={() => setMove(st)}>Move money</Button>
                <Button variant="ghost" className="min-h-9" onClick={() => setEdit(st.budget)}>Edit</Button>
              </div>
            </div>
            <BudgetMeter name="Total" pct={st.total.pct} remaining={st.total.remaining} currency={st.budget.currency} />
            <ul className="flex flex-col gap-2">
              {st.lines.map((l) => (
                <li key={l.lineId}>
                  <BudgetMeter name={`${l.categoryId ? catName(look.categories, l.categoryId) : "Everything"}${l.optional ? " (optional)" : ""}`} pct={l.pct} remaining={l.remaining} currency={st.budget.currency} />
                  <p className="text-xs text-muted">
                    <Amount minor={l.spent} currency={st.budget.currency} /> of <Amount minor={l.planned} currency={st.budget.currency} />
                    {BigInt(l.carriedIn) > 0n && <> · {money(l.carriedIn, st.budget.currency)} carried in</>}
                    {BigInt(l.movedIn) > 0n && <> · {money(l.movedIn, st.budget.currency)} moved in</>}
                    {BigInt(l.movedOut) > 0n && <> · {money(l.movedOut, st.budget.currency)} moved out</>}
                  </p>
                </li>
              ))}
            </ul>
            {BigInt(st.unbudgeted) > 0n && <p className="text-xs text-muted">Also spent outside these categories: {money(st.unbudgeted, st.budget.currency)}</p>}
          </section>
        ))}

        {forecast.data && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">Next three months</h2>
            <p className="text-xs text-muted">Pay schedules and bills, plus your average day-to-day spending over the last three months.</p>
            <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-muted"><th className="p-2">Month</th><th className="p-2 text-right">Income</th><th className="p-2 text-right">Bills</th><th className="p-2 text-right">Spending</th><th className="p-2 text-right">Left</th></tr></thead>
                <tbody>{forecast.data.months.map((m) => (
                  <tr key={m.month} className="border-t border-border">
                    <td className="p-2">{fmtDate(`${m.month}-01`, { month: "long", year: "numeric" })}</td>
                    <td className="p-2 text-right"><Amount minor={m.income} currency={forecast.data!.currency} /></td>
                    <td className="p-2 text-right"><Amount minor={m.bills} currency={forecast.data!.currency} /></td>
                    <td className="p-2 text-right"><Amount minor={m.spending} currency={forecast.data!.currency} /></td>
                    <td className="p-2 text-right font-medium"><Amount minor={m.net} currency={forecast.data!.currency} tone /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Savings funds</h2><Button variant="secondary" onClick={() => setFund({})}>Add fund</Button></div>
          {(funds.data?.items ?? []).filter((x) => !x.archived).map((x) => (
            <button key={x.id} className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-3 text-left hover:bg-surface-raised" onClick={() => setFund(x)}>
              <span className="flex justify-between text-sm"><span>{x.name} <span className="text-xs text-muted">{x.kind}</span></span><span><Amount minor={x.balanceMinor} currency={x.currency} /> of {money(x.targetMinor, x.currency)}</span></span>
              <span className="h-2 overflow-hidden rounded-full bg-surface-raised" role="progressbar" aria-label={x.name} aria-valuenow={x.pct} aria-valuemin={0} aria-valuemax={100}><span className="block h-full rounded-full bg-primary" style={{ width: `${x.pct}%` }} /></span>
              {x.monthlyMinor && <span className="text-xs text-muted">{money(x.monthlyMinor, x.currency)} a month is set aside in safe-to-spend</span>}
            </button>
          ))}
        </section>
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Pay</h2><Button variant="secondary" onClick={() => setPay({})}>Add pay schedule</Button></div>
          {(pays.data?.items ?? []).map((p) => (
            <button key={p.id} className="flex justify-between rounded-xl border border-border bg-surface p-3 text-left text-sm hover:bg-surface-raised" onClick={() => setPay(p)}>
              <span>{p.name} <span className="text-xs text-muted">{p.frequency}{p.active ? "" : " · paused"}</span></span>
              <span><Amount minor={p.amountMinor} currency={p.currency} /> · next {fmtDate(p.nextDate, { day: "numeric", month: "short" })}</span>
            </button>
          ))}
        </section>
      </div>
      <Dialog open={!!edit} title={edit === "new" ? "New budget" : "Edit budget"} onClose={() => setEdit(null)}>
        {edit && <BudgetForm budget={edit === "new" ? null : edit} currency={cur} categories={look.categories} onDone={() => { setEdit(null); void reloadAll(); }} />}
      </Dialog>
      <Dialog open={!!move} title="Move money between categories" onClose={() => setMove(null)}>
        {move && <MoveForm st={move} categories={look.categories} onDone={() => { setMove(null); void budgets.reload(); }} />}
      </Dialog>
      <Dialog open={!!fund} title={fund?.id ? "Edit fund" : "Add fund"} onClose={() => setFund(null)}>
        {fund && <FundForm fund={fund} currency={cur} accounts={look.accounts} onDone={() => { setFund(null); void reloadAll(); }} />}
      </Dialog>
      <Dialog open={!!pay} title={pay?.id ? "Edit pay schedule" : "Add pay schedule"} onClose={() => setPay(null)}>
        {pay && <PayForm pay={pay} currency={cur} accounts={look.accounts} onDone={() => { setPay(null); void reloadAll(); }} />}
      </Dialog>
      <Dialog open={afford} title="Can I afford it?" onClose={() => setAfford(false)}>
        {afford && <Afford currency={cur} />}
      </Dialog>
    </PrivacyProvider>
  );
}

function BudgetForm({ budget, currency, categories, onDone }: { budget: BudgetStatus["budget"] | null; currency: string; categories: ReturnType<typeof useLookups>["categories"]; onDone: () => void }) {
  const cur0 = budget?.currency ?? currency;
  const [f, setF] = useState({
    name: budget?.name ?? "Monthly",
    cycle: budget?.cycle ?? "monthly",
    startDay: String(budget?.startDay ?? 1),
    currency: cur0,
    carryForward: budget?.carryForward ?? false,
    startDate: budget?.startDate ?? "",
    endDate: budget?.endDate ?? "",
  });
  const [lines, setLines] = useState(budget?.lines.map((l) => ({ id: l.id as string | undefined, categoryId: l.categoryId ?? "", amount: typed(l.amountMinor, cur0), rollover: l.rollover, optional: l.optional })) ?? [{ id: undefined, categoryId: "", amount: "", rollover: false, optional: false }]);
  const [del, setDel] = useState(false);
  const act = useAction();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = lines.filter((l) => l.amount).map((l) => ({ ...(l.id ? { id: l.id } : {}), categoryId: l.categoryId || null, amountMinor: parseMoney(l.amount, f.currency), rollover: l.rollover, optional: l.optional }));
    if (parsed.some((l) => !l.amountMinor)) return act.setError("Each line needs an amount.");
    const body = { name: f.name, cycle: f.cycle, startDay: Number(f.startDay) || 1, currency: f.currency, carryForward: f.carryForward, startDate: f.startDate || null, endDate: f.endDate || null, lines: parsed };
    if (await act.run(() => (budget ? api(`/api/v1/cashflow/budgets/${budget.id}`, { method: "PATCH", body }) : api("/api/v1/cashflow/budgets", { method: "POST", body })))) onDone();
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={save}>
      <ErrorNote error={act.error} />
      <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Cycle"><Select value={f.cycle} onChange={(e) => setF({ ...f, cycle: e.target.value as typeof f.cycle })}><option value="monthly">Monthly</option><option value="weekly">Weekly</option><option value="event">Event or trip</option></Select></Field>
        {f.cycle === "monthly" && <Field label="Starts on day"><Input type="number" min={1} max={28} value={f.startDay} onChange={(e) => setF({ ...f, startDay: e.target.value })} /></Field>}
        {f.cycle === "weekly" && <Field label="Starts on"><Select value={f.startDay} onChange={(e) => setF({ ...f, startDay: e.target.value })}>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>}
        <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
      </div>
      {f.cycle === "event" && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="From"><Input type="date" required value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
          <Field label="To"><Input type="date" required value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
        </div>
      )}
      {f.cycle !== "event" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.carryForward} onChange={(e) => setF({ ...f, carryForward: e.target.checked })} /> Carry unspent money into the next cycle (lines marked below)</label>}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm">Limits</legend>
        {lines.map((l, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Select aria-label={`Category of line ${i + 1}`} className="flex-1" value={l.categoryId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, categoryId: e.target.value } : x)))}><option value="">Everything</option><CategoryOptions categories={categories} kind="expense" /></Select>
            <Input aria-label={`Limit of line ${i + 1}`} className="w-28" inputMode="decimal" placeholder="0.00" value={l.amount} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
            {f.carryForward && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={l.rollover} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, rollover: e.target.checked } : x)))} /> Carry</label>}
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={l.optional} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, optional: e.target.checked } : x)))} /> Optional</label>
            <Button type="button" variant="ghost" aria-label="Remove line" onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</Button>
          </div>
        ))}
        <div><Button type="button" variant="secondary" onClick={() => setLines([...lines, { id: undefined, categoryId: "", amount: "", rollover: false, optional: false }])}>Add line</Button></div>
      </fieldset>
      <div className="flex justify-between">
        {budget ? <Button type="button" variant="ghost" onClick={() => setDel(true)}>Delete</Button> : <span />}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title="Delete this budget?" text="Your transactions stay; only the limits go." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/cashflow/budgets/${budget!.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}

function MoveForm({ st, categories, onDone }: { st: BudgetStatus; categories: ReturnType<typeof useLookups>["categories"]; onDone: () => void }) {
  const [from, setFrom] = useState(st.lines[0]?.lineId ?? "");
  const [to, setTo] = useState(st.lines[1]?.lineId ?? "");
  const [amount, setAmount] = useState("");
  const act = useAction();
  const name = (id: string) => {
    const l = st.lines.find((x) => x.lineId === id);
    return l?.categoryId ? catName(categories, l.categoryId) : "Everything";
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const amountMinor = parseMoney(amount, st.budget.currency);
      if (!amountMinor) return act.setError("Enter an amount.");
      if (await act.run(() => api(`/api/v1/cashflow/budgets/${st.budget.id}/move`, { method: "POST", body: { fromLineId: from, toLineId: to, amountMinor, period: st.period.start } }))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <p className="text-sm text-muted">For this cycle only. The total stays the same.</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="From"><Select value={from} onChange={(e) => setFrom(e.target.value)}>{st.lines.map((l) => <option key={l.lineId} value={l.lineId}>{name(l.lineId)} ({money(l.remaining, st.budget.currency)} left)</option>)}</Select></Field>
        <Field label="To"><Select value={to} onChange={(e) => setTo(e.target.value)}>{st.lines.map((l) => <option key={l.lineId} value={l.lineId}>{name(l.lineId)}</option>)}</Select></Field>
      </div>
      <Field label={`Amount (${st.budget.currency})`}><Input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <div className="flex justify-end"><Button disabled={act.busy || from === to}>Move</Button></div>
    </form>
  );
}

function FundForm({ fund, currency, accounts, onDone }: { fund: Partial<Fund>; currency: string; accounts: ReturnType<typeof useLookups>["accounts"]; onDone: () => void }) {
  const c0 = fund.currency ?? currency;
  const [f, setF] = useState({ name: fund.name ?? "", kind: fund.kind ?? "savings", currency: c0, target: typed(fund.targetMinor, c0), saved: typed(fund.savedMinor, c0), targetDate: fund.targetDate ?? "", monthly: typed(fund.monthlyMinor, c0), accountId: fund.accountId ?? "", archived: fund.archived ?? false });
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = { name: f.name, kind: f.kind, currency: f.currency, targetMinor: parseMoney(f.target, f.currency), savedMinor: parseMoney(f.saved, f.currency) ?? "0", targetDate: f.targetDate || null, monthlyMinor: parseMoney(f.monthly, f.currency), accountId: f.accountId || null, archived: f.archived };
      if (!body.targetMinor) return act.setError("Enter a target.");
      if (await act.run(() => (fund.id ? api(`/api/v1/cashflow/funds/${fund.id}`, { method: "PATCH", body }) : api("/api/v1/cashflow/funds", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Kind"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind })}><option value="savings">Savings goal</option><option value="emergency">Emergency fund</option><option value="sinking">Sinking fund</option></Select></Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Target"><Input inputMode="decimal" required value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></Field>
        <Field label="By"><Input type="date" value={f.targetDate} onChange={(e) => setF({ ...f, targetDate: e.target.value })} /></Field>
      </div>
      <Field label="Kept in account" hint="Its balance is the amount saved"><Select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}><option value="">Not linked</option>{accounts.filter((a) => a.currency === f.currency).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
      <div className="grid grid-cols-2 gap-2">
        {!f.accountId && <Field label="Saved so far"><Input inputMode="decimal" value={f.saved} onChange={(e) => setF({ ...f, saved: e.target.value })} /></Field>}
        <Field label="Set aside each month"><Input inputMode="decimal" value={f.monthly} onChange={(e) => setF({ ...f, monthly: e.target.value })} /></Field>
      </div>
      {fund.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} /> Archived</label>}
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}

function PayForm({ pay, currency, accounts, onDone }: { pay: Partial<PaySchedule>; currency: string; accounts: ReturnType<typeof useLookups>["accounts"]; onDone: () => void }) {
  const c0 = pay.currency ?? currency;
  const [f, setF] = useState({ name: pay.name ?? "Salary", currency: c0, amount: typed(pay.amountMinor, c0), frequency: pay.frequency ?? "monthly", nextDate: pay.nextDate ?? "", accountId: pay.accountId ?? "", active: pay.active ?? true });
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = { name: f.name, currency: f.currency, amountMinor: parseMoney(f.amount, f.currency), frequency: f.frequency, nextDate: f.nextDate, accountId: f.accountId || null, active: f.active };
      if (!body.amountMinor) return act.setError("Enter an amount.");
      if (await act.run(() => (pay.id ? api(`/api/v1/cashflow/pay-schedules/${pay.id}`, { method: "PATCH", body }) : api("/api/v1/cashflow/pay-schedules", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Amount"><Input inputMode="decimal" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Every"><Select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value as typeof f.frequency })}><option value="monthly">Month</option><option value="biweekly">Two weeks</option><option value="weekly">Week</option></Select></Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Next pay day"><Input type="date" required value={f.nextDate} onChange={(e) => setF({ ...f, nextDate: e.target.value })} /></Field>
        <Field label="Paid into"><Select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}

function Afford({ currency }: { currency: string }) {
  const [amount, setAmount] = useState("");
  const [answer, setAnswer] = useState<{ affordable: boolean; reason: string } | null>(null);
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const amountMinor = parseMoney(amount, currency);
      if (!amountMinor) return act.setError("Enter an amount.");
      const r = await act.run(() => api<{ affordable: boolean; reason: string }>("/api/v1/cashflow/afford", { method: "POST", body: { amountMinor } }));
      if (r) setAnswer(r);
    }}>
      <ErrorNote error={act.error} />
      <Field label={`How much (${currency})`}><Input inputMode="decimal" required autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <Button disabled={act.busy}>Check</Button>
      {answer && <p className={cx("rounded-xl p-3 text-sm", answer.affordable ? "bg-success/10" : "bg-danger/10")} role="status">{answer.reason}</p>}
    </form>
  );
}
