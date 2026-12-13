"use client";

import { useState } from "react";
import type { Insights, ReportResult, SavedReport } from "@/contract/cashflow";
import { TXN_LABELS, TXN_TYPES } from "@/contract/cashflow";
import { api } from "@/lib/api-client";
import { Button, Dialog, Field, Input, Select } from "@/components/ui";
import { ErrorNote, PageHead, RankBars, Stat, Tabs, TrendChart, fmtDate, shiftDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { PairBars, compact } from "./charts";
import { Amount, CashflowNav, CategoryOptions, PrivacyProvider, chartValue, money, useLookups, usePrivacy } from "./shared";

type Range = "month" | "3m" | "12m" | "custom";

function rangeOf(r: Range, custom: { from: string; to: string }) {
  const today = todayLocal();
  if (r === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  if (r === "3m") return { from: shiftDate(today, -90), to: today };
  if (r === "12m") return { from: shiftDate(today, -365), to: today };
  return custom;
}

export function InsightsView() {
  const look = useLookups();
  const [range, setRange] = useState<Range>("month");
  const [custom, setCustom] = useState({ from: shiftDate(todayLocal(), -30), to: todayLocal() });
  const { from, to } = rangeOf(range, custom);
  const { data, error } = useLoad<Insights>(`/api/v1/cashflow/insights?from=${from}&to=${to}`);
  const [builder, setBuilder] = useState(false);

  return (
    <PrivacyProvider on={look.profile?.privacyMode ?? false}>
      <div className="flex flex-col gap-5">
        <PageHead title="Insights and reports" actions={<>
          <Button variant="secondary" onClick={() => window.print()}>Print or save as PDF</Button>
          <a href={`/api/v1/cashflow/export?kind=transactions&format=xlsx&from=${from}&to=${to}`}><Button variant="secondary">Excel</Button></a>
          <Button onClick={() => setBuilder(true)}>Custom report</Button>
        </>}>
          <CashflowNav />
        </PageHead>
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <Tabs value={range} onChange={setRange} options={[{ value: "month", label: "This month" }, { value: "3m", label: "3 months" }, { value: "12m", label: "12 months" }, { value: "custom", label: "Dates" }]} />
          {range === "custom" && (
            <>
              <Field label="From"><Input type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></Field>
              <Field label="To"><Input type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></Field>
            </>
          )}
        </div>
        <ErrorNote error={error ?? look.error} />
        {!data ? <p className="text-sm text-muted">Loading…</p> : <Body data={data} />}
        <SavedReports look={look} />
      </div>
      <Dialog open={builder} title="Custom report" onClose={() => setBuilder(false)}>
        {builder && <ReportBuilder look={look} initial={{ from, to }} onSaved={() => setBuilder(false)} />}
      </Dialog>
    </PrivacyProvider>
  );
}

function Body({ data }: { data: Insights }) {
  const cur = data.currency;
  const { hidden } = usePrivacy();
  const v = (m: string) => chartValue(m, cur);
  const fmt = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n);
  const top = data.byCategory.filter((c) => BigInt(c.amountMinor) > 0n).slice(0, 10);
  return (
    <>
      <p className="text-sm text-muted">{fmtDate(data.from)} – {fmtDate(data.to)} · in {cur}</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Income" value={<Amount minor={data.totals.income} currency={cur} />} />
        <Stat label="Spending" value={<Amount minor={data.totals.expense} currency={cur} />} />
        <Stat label="Net" value={<Amount minor={data.totals.net} currency={cur} sign tone />} />
        <Stat label="Needs / wants" value={<><Amount minor={data.needsWants.need} currency={cur} /> / <Amount minor={data.needsWants.want} currency={cur} /></>} sub={BigInt(data.needsWants.unset) > 0n ? <>Not marked: <Amount minor={data.needsWants.unset} currency={cur} /></> : undefined} />
      </div>
      <PairBars
        title="Income and spending by month"
        names={["Income", "Spending"]}
        axis={compact}
        rows={data.byMonth.map((m) => ({ label: fmtDate(`${m.month}-01`, { month: "short" }), a: v(m.income), b: v(m.expense), aText: money(m.income, cur), bText: money(m.expense, cur) }))}
      />
      {hidden ? <p className="text-sm text-muted">Charts are hidden while privacy mode is on.</p> : (
        <div className="grid gap-4 md:grid-cols-2">
          <RankBars title="Spending by category" rows={top.map((c) => ({ label: c.label, value: v(c.amountMinor) }))} format={fmt} />
          <RankBars title="Top payees" rows={data.byPayee.slice(0, 10).map((c) => ({ label: c.label, value: v(c.amountMinor) }))} format={fmt} />
          <div className="md:col-span-2">
            <TrendChart title="Spending each day" kind="bar" points={data.byDay.map((d) => ({ x: d.date, y: v(d.expense) }))} format={fmt} />
          </div>
          {data.byTag.length > 0 && <RankBars title="By tag" rows={data.byTag.slice(0, 10).map((c) => ({ label: `#${c.label}`, value: v(c.amountMinor) }))} format={fmt} />}
          {data.watchlist.length > 0 && <RankBars title="Watchlist" rows={data.watchlist.map((w) => ({ label: w.key, value: v(w.spentMinor), target: v(w.limitMinor) }))} format={fmt} />}
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="Transfers">
          <Line label="Moved between accounts" minor={data.transfers.moved} cur={cur} />
          <Line label="In transit now" minor={data.transfers.inTransit} cur={cur} />
          <Line label="Transfer fees" minor={data.transfers.fees} cur={cur} />
          <Line label="Sent abroad" minor={data.transfers.sentAbroad} cur={cur} />
        </Panel>
        <Panel title="Tax and interest">
          <Line label="Tax paid" minor={data.tax.paid} cur={cur} />
          <Line label="Tax withheld" minor={data.tax.withheld} cur={cur} />
          <Line label="Interest paid" minor={data.interest.paid} cur={cur} />
          <Line label="Interest earned" minor={data.interest.earned} cur={cur} />
        </Panel>
        <Panel title="Send money home">
          {data.sentHome.length === 0 ? <p className="text-muted">No international transfers to people.</p> : data.sentHome.map((s) => <Line key={s.recipientId} label={`${s.name} (${s.count})`} minor={s.amountMinor} cur={cur} />)}
        </Panel>
      </div>
      {data.byCurrency.length > 1 && (
        <Panel title="By account currency">
          {data.byCurrency.map((c) => <p key={c.currency} className="flex justify-between"><span>{c.currency}</span><span>In <Amount minor={c.income} currency={c.currency} /> · Out <Amount minor={c.expense} currency={c.currency} /></span></p>)}
        </Panel>
      )}
    </>
  );
}

const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="flex flex-col gap-1 rounded-2xl border border-border bg-surface p-4 text-sm"><h2 className="mb-1 font-semibold">{title}</h2>{children}</section>
);
const Line = ({ label, minor, cur }: { label: string; minor: string; cur: string }) => (
  <p className="flex justify-between gap-2"><span className="text-muted">{label}</span><Amount minor={minor} currency={cur} /></p>
);

type Def = { from?: string | null; to?: string | null; groupBy: "category" | "tag" | "payee" | "month" | "account" | "type"; types?: string[] | null; accountIds?: string[] | null; categoryIds?: string[] | null; tags?: string[] | null };

function SavedReports({ look }: { look: ReturnType<typeof useLookups> }) {
  const { data, reload } = useLoad<{ items: SavedReport[] }>("/api/v1/cashflow/reports");
  const [open, setOpen] = useState<SavedReport | null>(null);
  if (!data?.items.length) return null;
  return (
    <section className="flex flex-col gap-2 print:hidden">
      <h2 className="text-lg font-semibold">Saved reports</h2>
      <div className="flex flex-wrap gap-2">{data.items.map((r) => <Button key={r.id} variant="secondary" onClick={() => setOpen(r)}>{r.name}</Button>)}</div>
      <Dialog open={!!open} title={open?.name ?? ""} onClose={() => setOpen(null)}>
        {open && <ReportBuilder look={look} saved={open} onSaved={() => { setOpen(null); void reload(); }} />}
      </Dialog>
    </section>
  );
}

function ReportBuilder({ look, saved, initial, onSaved }: { look: ReturnType<typeof useLookups>; saved?: SavedReport; initial?: { from: string; to: string }; onSaved: () => void }) {
  const [def, setDef] = useState<Def>((saved?.definition as Def) ?? { from: initial?.from, to: initial?.to, groupBy: "category" });
  const [name, setName] = useState(saved?.name ?? "");
  const [result, setResult] = useState<ReportResult | null>(null);
  const act = useAction();
  const clean = (): Def => ({ ...def, from: def.from || null, to: def.to || null, types: def.types?.length ? def.types : null, categoryIds: def.categoryIds?.length ? def.categoryIds : null, accountIds: def.accountIds?.length ? def.accountIds : null });
  const run = async () => {
    const r = await act.run(() => api<ReportResult>("/api/v1/cashflow/reports/run", { method: "POST", body: clean() }));
    if (r) setResult(r);
  };
  const save = async () => {
    if (!name.trim()) return act.setError("Name the report to save it.");
    const body = { name: name.trim(), definition: clean() };
    if (await act.run(() => (saved ? api(`/api/v1/cashflow/reports/${saved.id}`, { method: "PATCH", body }) : api("/api/v1/cashflow/reports", { method: "POST", body })))) onSaved();
  };
  const remove = async () => saved && (await act.run(() => api(`/api/v1/cashflow/reports/${saved.id}`, { method: "DELETE" }))) && onSaved();
  return (
    <div className="flex flex-col gap-3 text-sm">
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="From"><Input type="date" value={def.from ?? ""} onChange={(e) => setDef({ ...def, from: e.target.value })} /></Field>
        <Field label="To"><Input type="date" value={def.to ?? ""} onChange={(e) => setDef({ ...def, to: e.target.value })} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Group by"><Select value={def.groupBy} onChange={(e) => setDef({ ...def, groupBy: e.target.value as Def["groupBy"] })}>{["category", "tag", "payee", "month", "account", "type"].map((g) => <option key={g} value={g}>{g[0].toUpperCase() + g.slice(1)}</option>)}</Select></Field>
        <Field label="Type"><Select value={def.types?.[0] ?? ""} onChange={(e) => setDef({ ...def, types: e.target.value ? [e.target.value] : null })}><option value="">All</option>{TXN_TYPES.map((t) => <option key={t} value={t}>{TXN_LABELS[t]}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Account"><Select value={def.accountIds?.[0] ?? ""} onChange={(e) => setDef({ ...def, accountIds: e.target.value ? [e.target.value] : null })}><option value="">All</option>{look.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Category"><Select value={def.categoryIds?.[0] ?? ""} onChange={(e) => setDef({ ...def, categoryIds: e.target.value ? [e.target.value] : null })}><option value="">All</option><CategoryOptions categories={look.categories} /></Select></Field>
      </div>
      <Button variant="secondary" onClick={run} disabled={act.busy}>Run</Button>
      {result && (
        <div className="max-h-72 overflow-auto rounded-xl border border-border">
          <table className="w-full">
            <thead className="sticky top-0 bg-surface"><tr className="text-left text-muted"><th className="p-1">{def.groupBy}</th><th className="p-1 text-right">Income</th><th className="p-1 text-right">Spending</th><th className="p-1 text-right">Entries</th></tr></thead>
            <tbody>
              {result.rows.map((r) => <tr key={r.key} className="border-t border-border tabular-nums"><td className="p-1">{r.label}</td><td className="p-1 text-right"><Amount minor={r.income} currency={result.currency} /></td><td className="p-1 text-right"><Amount minor={r.expense} currency={result.currency} /></td><td className="p-1 text-right">{r.count}</td></tr>)}
              <tr className="border-t border-border font-medium"><td className="p-1">Total</td><td className="p-1 text-right"><Amount minor={result.totals.income} currency={result.currency} /></td><td className="p-1 text-right"><Amount minor={result.totals.expense} currency={result.currency} /></td><td /></tr>
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-end gap-2">
        <Field label="Save as"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Monthly food" /></Field>
        <Button onClick={save} disabled={act.busy}>Save</Button>
        {saved && <Button variant="ghost" onClick={remove}>Delete</Button>}
      </div>
    </div>
  );
}
