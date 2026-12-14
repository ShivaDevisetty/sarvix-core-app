"use client";

import Link from "next/link";
import { useState } from "react";
import type { Asset, Goal, Liability, WealthOverview } from "@/contract/wealth";
import { ASSET_LABELS, ASSET_TYPES, LIABILITY_TYPES } from "@/contract/wealth";
import { api } from "@/lib/api-client";
import { Attachments } from "@/modules/files/ui/attachments";
import { Alert, Button, Chip, Dialog, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, RankBars, Stat, Tabs, TrendChart, fmtDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { Amount, CURRENCIES, PrivacyProvider, chartValue, money, parseMoney, typed, useLookups, usePrivacy } from "@/modules/cashflow/ui/shared";

const LIABILITY_LABELS: Record<string, string> = { tax: "Tax due", accrued_interest: "Interest owed", mortgage: "Mortgage", other: "Other" };
type Tab = "overview" | "assets" | "liabilities" | "goals";

export function WealthView() {
  const { data, error, reload } = useLoad<WealthOverview>("/api/v1/wealth/overview");
  const [tab, setTab] = useState<Tab>("overview");
  const act = useAction();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const snapshot = async () => (await act.run(() => api("/api/v1/wealth/snapshots", { method: "POST" }))) && reload();

  return (
    <PrivacyProvider on={data.privacyMode}>
      <div className="flex flex-col gap-5">
        <PageHead title="Wealth" actions={<>
          <a href="/api/v1/wealth/export" download="sarvix-wealth.json"><Button variant="secondary">Export</Button></a>
          <Button variant="secondary" onClick={snapshot} disabled={act.busy}>Save today&apos;s snapshot</Button>
        </>} />
        <ErrorNote error={act.error} />
        <Tabs value={tab} onChange={setTab} options={[{ value: "overview", label: "Net worth" }, { value: "assets", label: "Assets" }, { value: "liabilities", label: "Liabilities" }, { value: "goals", label: "Goals" }]} />
        {tab === "overview" && <Overview data={data} />}
        {tab === "assets" && <Assets currency={data.currency} onChange={reload} />}
        {tab === "liabilities" && <Liabilities currency={data.currency} onChange={reload} />}
        {tab === "goals" && <Goals currency={data.currency} onChange={reload} />}
      </div>
    </PrivacyProvider>
  );
}

function Overview({ data }: { data: WealthOverview }) {
  const cur = data.currency;
  const { hidden } = usePrivacy();
  const v = (m: string) => chartValue(m, cur);
  const fmt = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: cur, notation: "compact", maximumFractionDigits: 1 }).format(n);
  return (
    <>
      {data.missingRates.length > 0 && <Alert>No exchange rate yet for {data.missingRates.join(", ")}. Those amounts are left out until you <Link className="font-medium text-primary hover:underline" href="/cashflow/settings#rates">add a rate</Link>.</Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Net worth" value={<Amount minor={data.totalMinor} currency={cur} tone />} sub={`as of ${fmtDate(data.date)}`} />
        <Stat label="Liquid" value={<Amount minor={data.liquidMinor} currency={cur} tone />} sub="Cash, bank and liquid assets, less cards" />
        <Stat label="You own" value={<Amount minor={data.assetsMinor} currency={cur} />} />
        <Stat label="You owe" value={<Amount minor={data.liabilitiesMinor} currency={cur} />} />
      </div>
      <p className="text-xs text-muted">Accounts, money lent and debts come from Cashflow; an asset linked to an account is counted once.</p>
      {hidden ? <p className="text-sm text-muted">Charts are hidden while privacy mode is on.</p> : (
        <>
          <TrendChart title="Net worth by month" points={data.history.map((s) => ({ x: s.month, y: v(s.totalMinor) }))} format={fmt} xLabel={(x) => fmtDate(x, { month: "short", year: "2-digit" })} />
          {data.history.length < 2 && <p className="-mt-3 text-xs text-muted">A snapshot is saved each month, so the line grows over time.</p>}
          <div className="grid gap-4 md:grid-cols-2">
            <RankBars title="What you own" rows={data.byType.filter((s) => BigInt(s.amountMinor) > 0n).map((s) => ({ label: s.label, value: v(s.amountMinor) }))} format={fmt} />
            <RankBars title="What you owe" rows={data.owed.filter((s) => BigInt(s.amountMinor) > 0n).map((s) => ({ label: s.label, value: v(s.amountMinor) }))} format={fmt} />
            {data.byCurrency.length > 1 && <RankBars title="By currency" rows={data.byCurrency.map((s) => ({ label: s.label, value: v(s.amountMinor) }))} format={fmt} />}
          </div>
        </>
      )}
      {data.goals.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Goals</h2>
          {data.goals.map((g) => <GoalMeter key={g.id} goal={g} />)}
        </section>
      )}
    </>
  );
}

function GoalMeter({ goal }: { goal: Goal }) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <div className="flex justify-between"><span>{goal.name}{goal.achievedAt && <Chip>Reached</Chip>}</span><span className="text-muted"><Amount minor={goal.currentMinor} currency={goal.currency} /> of {money(goal.targetMinor, goal.currency)}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-raised" role="progressbar" aria-label={goal.name} aria-valuenow={goal.pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(goal.pct, 100)}%` }} /></div>
    </div>
  );
}

function Assets({ currency, onChange }: { currency: string; onChange: () => unknown }) {
  const { data, error, reload } = useLoad<{ items: Asset[] }>("/api/v1/wealth/assets");
  const [edit, setEdit] = useState<Partial<Asset> | null>(null);
  const [value, setValue] = useState<Asset | null>(null);
  const done = () => { void reload(); void onChange(); };
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const live = data.items.filter((a) => !a.archived);
  return (
    <section className="flex flex-col gap-3">
      <div className="flex justify-end"><Button onClick={() => setEdit({ type: "fixed_deposit", currency })}>Add asset</Button></div>
      {live.length === 0 ? <EmptyState>Add what you own outside your accounts: deposits, retirement funds, property, gold, vehicles and investments.</EmptyState> : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {live.map((a) => (
            <li key={a.id} className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-3">
              <div className="flex justify-between gap-2"><span className="font-medium">{a.name}</span><Amount minor={a.valueMinor} currency={a.currency} /></div>
              <p className="text-xs text-muted">{ASSET_LABELS[a.type]}{a.liquid ? " · liquid" : ""}{a.accountId ? " · from its Cashflow account" : a.valueDate ? ` · valued ${fmtDate(a.valueDate)}` : " · no value yet"}</p>
              <div className="flex gap-2">
                {!a.accountId && <Button variant="secondary" className="min-h-9" onClick={() => setValue(a)}>Update value</Button>}
                <Button variant="ghost" className="min-h-9" onClick={() => setEdit(a)}>Edit</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!edit} title={edit?.id ? "Edit asset" : "Add asset"} onClose={() => setEdit(null)}>
        {edit && <AssetForm asset={edit} onDone={() => { setEdit(null); done(); }} />}
      </Dialog>
      <Dialog open={!!value} title={`Value of ${value?.name ?? ""}`} onClose={() => setValue(null)}>
        {value && <Valuations asset={value} onDone={() => { setValue(null); done(); }} />}
      </Dialog>
    </section>
  );
}

function AssetForm({ asset, onDone }: { asset: Partial<Asset>; onDone: () => void }) {
  const look = useLookups();
  const [f, setF] = useState({ name: asset.name ?? "", type: asset.type ?? "fixed_deposit", currency: asset.currency ?? "INR", liquid: asset.liquid ?? false, accountId: asset.accountId ?? "", note: asset.note ?? "", archived: asset.archived ?? false, value: "", valueDate: todayLocal() });
  const [del, setDel] = useState(false);
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body: Record<string, unknown> = { name: f.name, type: f.type, currency: f.currency, liquid: f.liquid, accountId: f.accountId || null, note: f.note || null, archived: f.archived };
      if (!asset.id && !f.accountId && f.value) {
        const v = parseMoney(f.value, f.currency);
        if (!v) return act.setError("Enter a value greater than zero.");
        Object.assign(body, { valueMinor: v, valueDate: f.valueDate });
      }
      if (await act.run(() => (asset.id ? api(`/api/v1/wealth/assets/${asset.id}`, { method: "PATCH", body }) : api("/api/v1/wealth/assets", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Kind"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as typeof f.type })}>{ASSET_TYPES.map((t) => <option key={t} value={t}>{ASSET_LABELS[t]}</option>)}</Select></Field>
      </div>
      <Field label="Is a Cashflow account" hint="Then its balance is its value, counted once"><Select value={f.accountId} onChange={(e) => { const a = look.accounts.find((x) => x.id === e.target.value); setF({ ...f, accountId: e.target.value, ...(a ? { currency: a.currency } : {}) }); }}><option value="">No</option>{look.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</Select></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Currency"><Select disabled={!!f.accountId} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={f.liquid} onChange={(e) => setF({ ...f, liquid: e.target.checked })} /> Can become cash within days</label>
      </div>
      {!asset.id && !f.accountId && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Value now"><Input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
          <Field label="As of"><Input type="date" value={f.valueDate} onChange={(e) => setF({ ...f, valueDate: e.target.value })} /></Field>
        </div>
      )}
      <Field label="Note"><Textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      {asset.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} /> Archived (sold or closed; left out of net worth)</label>}
      {asset.id && <Attachments module="asset" recordId={asset.id} />}
      <div className="flex justify-between">
        {asset.id ? <Button type="button" variant="ghost" onClick={() => setDel(true)}>Delete</Button> : <span />}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title={`Delete ${asset.name}?`} text="Its value history goes too. Archive it to keep the history." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/wealth/assets/${asset.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}

function Valuations({ asset, onDone }: { asset: Asset; onDone: () => void }) {
  const [date, setDate] = useState(todayLocal());
  const [value, setValue] = useState(typed(asset.valueMinor, asset.currency));
  const act = useAction();
  return (
    <div className="flex flex-col gap-3 text-sm">
      <ErrorNote error={act.error} />
      <form className="flex flex-col gap-3" onSubmit={async (e) => {
        e.preventDefault();
        const valueMinor = parseMoney(value, asset.currency);
        if (!valueMinor) return act.setError("Enter a value greater than zero.");
        if (await act.run(() => api(`/api/v1/wealth/assets/${asset.id}/valuations`, { method: "POST", body: { date, valueMinor } }))) onDone();
      }}>
        <div className="grid grid-cols-2 gap-2">
          <Field label={`Value (${asset.currency})`}><Input inputMode="decimal" required value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          <Field label="As of"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <div className="flex justify-end"><Button disabled={act.busy}>Save value</Button></div>
      </form>
      {asset.valuations.length > 0 && (
        <ul className="flex flex-col divide-y divide-border">
          {asset.valuations.map((v) => (
            <li key={v.id} className="flex items-center justify-between py-1">
              <span>{fmtDate(v.date)}</span>
              <span className="flex items-center gap-2">{money(v.valueMinor, asset.currency)}<Button variant="ghost" className="min-h-8" aria-label={`Remove value of ${fmtDate(v.date)}`} onClick={async () => (await act.run(() => api(`/api/v1/wealth/assets/${asset.id}/valuations/${v.id}`, { method: "DELETE" }))) && onDone()}>×</Button></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Liabilities({ currency, onChange }: { currency: string; onChange: () => unknown }) {
  const { data, error, reload } = useLoad<{ items: Liability[] }>("/api/v1/wealth/liabilities");
  const [edit, setEdit] = useState<Partial<Liability> | null>(null);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  return (
    <section className="flex flex-col gap-3">
      <p className="text-sm text-muted">Loans and money you owe people are in <Link className="font-medium text-primary hover:underline" href="/cashflow/debts">Debts</Link>, and card balances in <Link className="font-medium text-primary hover:underline" href="/cashflow/accounts">Accounts</Link>. Add anything else you owe here.</p>
      <div className="flex justify-end"><Button onClick={() => setEdit({ type: "other", currency, asOf: todayLocal() })}>Add liability</Button></div>
      {data.items.filter((l) => !l.archived).length === 0 ? <EmptyState>Nothing else owed.</EmptyState> : (
        <ul className="flex flex-col divide-y divide-border card">
          {data.items.filter((l) => !l.archived).map((l) => (
            <li key={l.id}><button className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-surface-raised" onClick={() => setEdit(l)}><span>{l.name} <span className="text-xs text-muted">{LIABILITY_LABELS[l.type]} · as of {fmtDate(l.asOf)}</span></span><Amount minor={l.balanceMinor} currency={l.currency} /></button></li>
          ))}
        </ul>
      )}
      <Dialog open={!!edit} title={edit?.id ? "Edit liability" : "Add liability"} onClose={() => setEdit(null)}>
        {edit && <LiabilityForm item={edit} onDone={() => { setEdit(null); void reload(); void onChange(); }} />}
      </Dialog>
    </section>
  );
}

function LiabilityForm({ item, onDone }: { item: Partial<Liability>; onDone: () => void }) {
  const c0 = item.currency ?? "INR";
  const [f, setF] = useState({ name: item.name ?? "", type: item.type ?? "other", currency: c0, balance: typed(item.balanceMinor, c0), asOf: item.asOf ?? todayLocal(), note: item.note ?? "", archived: item.archived ?? false });
  const [del, setDel] = useState(false);
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const balanceMinor = parseMoney(f.balance, f.currency);
      if (!balanceMinor) return act.setError("Enter the amount owed.");
      const body = { name: f.name, type: f.type, currency: f.currency, balanceMinor, asOf: f.asOf, note: f.note || null, archived: f.archived };
      if (await act.run(() => (item.id ? api(`/api/v1/wealth/liabilities/${item.id}`, { method: "PATCH", body }) : api("/api/v1/wealth/liabilities", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Kind"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as typeof f.type })}>{LIABILITY_TYPES.map((t) => <option key={t} value={t}>{LIABILITY_LABELS[t]}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Amount owed"><Input inputMode="decimal" required value={f.balance} onChange={(e) => setF({ ...f, balance: e.target.value })} /></Field>
        <Field label="As of"><Input type="date" value={f.asOf} onChange={(e) => setF({ ...f, asOf: e.target.value })} /></Field>
      </div>
      <Field label="Note"><Textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      {item.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} /> Paid off (archived)</label>}
      <div className="flex justify-between">
        {item.id ? <Button type="button" variant="ghost" onClick={() => setDel(true)}>Delete</Button> : <span />}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title={`Delete ${item.name}?`} text="It is removed from net worth." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/wealth/liabilities/${item.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}

function Goals({ currency, onChange }: { currency: string; onChange: () => unknown }) {
  const { data, error, reload } = useLoad<{ items: Goal[] }>("/api/v1/wealth/goals");
  const [edit, setEdit] = useState<Partial<Goal> | null>(null);
  const act = useAction();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  return (
    <section className="flex flex-col gap-3">
      <ErrorNote error={act.error} />
      <div className="flex justify-end"><Button onClick={() => setEdit({ kind: "net_worth", currency })}>Add goal</Button></div>
      {data.items.length === 0 ? <EmptyState>Set a net worth or emergency-cash target and watch it fill up.</EmptyState> : data.items.map((g) => (
        <div key={g.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
          <GoalMeter goal={g} />
          <p className="text-xs text-muted">{g.kind === "liquid" ? "Liquid money" : "Net worth"}{g.targetDate ? ` · by ${fmtDate(g.targetDate)}` : ""}</p>
          <div className="flex gap-2">
            {g.achievedAt && !g.milestoneId && <Button variant="secondary" className="min-h-9" onClick={async () => (await act.run(() => api(`/api/v1/wealth/goals/${g.id}/milestone`, { method: "POST" }))) && reload()}>Add to My Journey</Button>}
            {g.milestoneId && <Link href="/journey" className="text-sm font-medium text-primary hover:underline">In My Journey</Link>}
            <Button variant="ghost" className="min-h-9" onClick={() => setEdit(g)}>Edit</Button>
          </div>
        </div>
      ))}
      <Dialog open={!!edit} title={edit?.id ? "Edit goal" : "Add goal"} onClose={() => setEdit(null)}>
        {edit && <GoalForm goal={edit} onDone={() => { setEdit(null); void reload(); void onChange(); }} />}
      </Dialog>
    </section>
  );
}

function GoalForm({ goal, onDone }: { goal: Partial<Goal>; onDone: () => void }) {
  const c0 = goal.currency ?? "INR";
  const [f, setF] = useState({ name: goal.name ?? "", kind: goal.kind ?? "net_worth", currency: c0, target: typed(goal.targetMinor, c0), targetDate: goal.targetDate ?? "" });
  const [del, setDel] = useState(false);
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const targetMinor = parseMoney(f.target, f.currency);
      if (!targetMinor) return act.setError("Enter a target.");
      const body = { name: f.name, kind: f.kind, currency: f.currency, targetMinor, targetDate: f.targetDate || null };
      if (await act.run(() => (goal.id ? api(`/api/v1/wealth/goals/${goal.id}`, { method: "PATCH", body }) : api("/api/v1/wealth/goals", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Measure"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind })}><option value="net_worth">Net worth</option><option value="liquid">Liquid money</option></Select></Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{[...new Set([f.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Target"><Input inputMode="decimal" required value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></Field>
        <Field label="By"><Input type="date" value={f.targetDate} onChange={(e) => setF({ ...f, targetDate: e.target.value })} /></Field>
      </div>
      <div className="flex justify-between">
        {goal.id ? <Button type="button" variant="ghost" onClick={() => setDel(true)}>Delete</Button> : <span />}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title={`Delete ${goal.name}?`} text="A My Journey milestone made from it stays." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/wealth/goals/${goal.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}
