"use client";

import { useEffect, useState } from "react";
import type { Category, FinanceProfile, ManualRate, RateAnswer, Recipient, Tag } from "@/contract/cashflow";
import { RECIPIENT_KINDS } from "@/contract/cashflow";
import { api } from "@/lib/api-client";
import { Button, Chip, Dialog, Field, Input, Select } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, TrendChart, fmtDate, shiftDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { CURRENCIES, CashflowNav, CategoryOptions, catName, money, parseMoney, useLookups } from "./shared";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SOURCE: Record<string, string> = { same: "Same currency", manual: "Your rate", ecb: "European Central Bank" };

export function CashflowSettingsView() {
  const look = useLookups();
  if (look.error) return <><CashflowNav /><ErrorNote error={look.error} /></>;
  if (!look.ready || !look.profile) return <><CashflowNav /><p className="text-sm text-muted">Loading…</p></>;
  return (
    <div className="flex flex-col gap-6">
      <PageHead title="Cashflow settings"><CashflowNav /></PageHead>
      <General profile={look.profile} onSaved={look.reload} />
      <Rates profile={look.profile} />
      <Categories categories={look.categories} onSaved={look.reload} />
      <Favourites profile={look.profile} look={look} />
      <Watchlist profile={look.profile} categories={look.categories} onSaved={look.reload} />
      <Tags />
      <Recipients />
    </div>
  );
}

function Section({ id, title, text, children }: { id?: string; title: string; text?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-3 card p-4">
      <div><h2 className="text-lg font-semibold">{title}</h2>{text && <p className="text-sm text-muted">{text}</p>}</div>
      {children}
    </section>
  );
}

function General({ profile, onSaved }: { profile: FinanceProfile; onSaved: () => unknown }) {
  const [f, setF] = useState(profile);
  const [method, setMethod] = useState("");
  const act = useAction();
  const save = async (patch: Partial<FinanceProfile>) => {
    setF({ ...f, ...patch });
    if (await act.run(() => api("/api/v1/cashflow/profile", { method: "PATCH", body: patch }))) void onSaved();
  };
  return (
    <Section title="General">
      <ErrorNote error={act.error} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Show totals in" hint="Each entry keeps the rate it was recorded at, so past totals don't change"><Select value={f.reportingCurrency} onChange={(e) => void save({ reportingCurrency: e.target.value, currencies: [...new Set([e.target.value, ...f.currencies])] })}>{[...new Set([f.reportingCurrency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Financial year starts in"><Select value={f.fyStartMonth} onChange={(e) => void save({ fyStartMonth: Number(e.target.value) })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select></Field>
      </div>
      <Field label="Currencies you use">
        <div className="flex flex-wrap gap-2">
          {CURRENCIES.map((c) => {
            const on = f.currencies.includes(c);
            return <button key={c} type="button" aria-pressed={on} disabled={c === f.reportingCurrency} onClick={() => void save({ currencies: on ? f.currencies.filter((x) => x !== c) : [...f.currencies, c] })} className={on ? "rounded-full bg-primary px-3 py-1 text-sm text-on-primary" : "rounded-full border border-border px-3 py-1 text-sm"}>{c}</button>;
          })}
        </div>
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.privacyMode} onChange={(e) => void save({ privacyMode: e.target.checked })} /> Privacy mode: hide amounts until tapped</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.taxTracking} onChange={(e) => void save({ taxTracking: e.target.checked })} /> Track tax on purchases and income (recording only, no tax calculation)</label>
      <Field label="Payment methods">
        <div className="flex flex-wrap items-center gap-2">
          {f.paymentMethods.map((m) => <Chip key={m}>{m} <button type="button" aria-label={`Remove ${m}`} onClick={() => void save({ paymentMethods: f.paymentMethods.filter((x) => x !== m) })}>×</button></Chip>)}
          <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); if (method.trim()) void save({ paymentMethods: [...f.paymentMethods, method.trim()] }); setMethod(""); }}>
            <Input aria-label="New payment method" value={method} onChange={(e) => setMethod(e.target.value)} placeholder="Add…" className="w-32" />
          </form>
        </div>
      </Field>
    </Section>
  );
}

function Rates({ profile }: { profile: FinanceProfile }) {
  const rep = profile.reportingCurrency;
  const others = profile.currencies.filter((c) => c !== rep);
  const [answers, setAnswers] = useState<RateAnswer[]>([]);
  const manual = useLoad<{ items: ManualRate[] }>("/api/v1/cashflow/rates/manual");
  const [chart, setChart] = useState(others[0] ?? "");
  const history = useLoad<{ points: Array<{ date: string; rate: string }> }>(chart ? `/api/v1/cashflow/rates/history?from=${chart}&to=${rep}&start=${shiftDate(todayLocal(), -90)}&end=${todayLocal()}` : null);
  const [add, setAdd] = useState(false);
  const act = useAction();
  useEffect(() => {
    let live = true;
    void Promise.all(others.map((c) => api<RateAnswer>(`/api/v1/cashflow/rates?from=${c}&to=${rep}`).catch(() => null))).then((r) => live && setAnswers(r.filter((x): x is RateAnswer => !!x)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rep, others.join(), manual.data]);
  return (
    <Section id="rates" title="Exchange rates" text="Daily rates come from the European Central Bank (no personal data is sent). Add your own rate for currencies it doesn't cover, or to use your bank's rate.">
      <ErrorNote error={act.error ?? manual.error} />
      {others.length === 0 ? <p className="text-sm text-muted">Add another currency above to see rates.</p> : (
        <ul className="flex flex-col divide-y divide-border text-sm">
          {others.map((c) => {
            const a = answers.find((x) => x.from === c);
            return (
              <li key={c} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>1 {c} = {a?.rate ? `${a.rate} ${rep}` : <span className="text-danger">no rate yet</span>}</span>
                <span className="text-xs text-muted">{a?.source ? `${SOURCE[a.source]}${a.rateDate ? `, ${fmtDate(a.rateDate)}` : ""}` : ""}</span>
              </li>
            );
          })}
        </ul>
      )}
      {chart && (
        <>
          <Field label="Rate history"><Select value={chart} onChange={(e) => setChart(e.target.value)}>{others.map((c) => <option key={c} value={c}>{c} → {rep}</option>)}</Select></Field>
          <TrendChart title={`${chart} in ${rep}, last 90 days`} points={(history.data?.points ?? []).map((p) => ({ x: p.date, y: Number(p.rate) }))} format={(v) => v.toPrecision(5)} />
        </>
      )}
      <div className="flex items-center justify-between"><h3 className="font-semibold">Your rates</h3><Button variant="secondary" onClick={() => setAdd(true)}>Add rate</Button></div>
      {(manual.data?.items ?? []).length === 0 ? <p className="text-sm text-muted">None.</p> : (
        <ul className="flex flex-col gap-1 text-sm">
          {manual.data!.items.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2">
              <span>1 {r.from} = {r.rate} {r.to} <span className="text-xs text-muted">from {fmtDate(r.validFrom)}</span></span>
              <Button variant="ghost" className="min-h-8" onClick={async () => (await act.run(() => api(`/api/v1/cashflow/rates/manual/${r.id}`, { method: "DELETE" }))) && manual.reload()}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={add} title="Add your own rate" onClose={() => setAdd(false)}>
        {add && <RateForm currencies={profile.currencies} rep={rep} onDone={() => { setAdd(false); void manual.reload(); }} />}
      </Dialog>
    </Section>
  );
}

function RateForm({ currencies, rep, onDone }: { currencies: string[]; rep: string; onDone: () => void }) {
  const [f, setF] = useState({ from: currencies.find((c) => c !== rep) ?? "USD", to: rep, rate: "", validFrom: todayLocal() });
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (await act.run(() => api("/api/v1/cashflow/rates/manual", { method: "POST", body: { ...f, rate: f.rate.trim() } }))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-3 gap-2">
        <Field label="1 of"><Select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })}>{[...new Set([...currencies, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="equals"><Input inputMode="decimal" required value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} placeholder="83.25" /></Field>
        <Field label="of"><Select value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })}>{[...new Set([...currencies, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</Select></Field>
      </div>
      <Field label="From date" hint="Used for entries on or after this date, until a newer rate"><Input type="date" value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} /></Field>
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}

function Categories({ categories, onSaved }: { categories: Category[]; onSaved: () => unknown }) {
  const [edit, setEdit] = useState<Partial<Category> | null>(null);
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const live = categories.filter((c) => c.kind === kind);
  const parents = live.filter((c) => !c.parentId);
  return (
    <Section title="Categories" text="Mark spending categories as needs or wants for the needs-and-wants view.">
      <div className="flex items-center justify-between">
        <div className="flex gap-2">{(["expense", "income"] as const).map((k) => <Button key={k} variant={kind === k ? "primary" : "secondary"} className="min-h-9" onClick={() => setKind(k)}>{k === "expense" ? "Spending" : "Income"}</Button>)}</div>
        <Button variant="secondary" onClick={() => setEdit({ kind })}>Add category</Button>
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        {parents.map((p) => (
          <li key={p.id}>
            <CatRow c={p} onEdit={setEdit} />
            <ul className="ml-5">{live.filter((c) => c.parentId === p.id).map((c) => <li key={c.id}><CatRow c={c} onEdit={setEdit} /></li>)}</ul>
          </li>
        ))}
      </ul>
      <Dialog open={!!edit} title={edit?.id ? "Edit category" : "Add category"} onClose={() => setEdit(null)}>
        {edit && <CategoryForm cat={edit} categories={categories} onDone={() => { setEdit(null); void onSaved(); }} />}
      </Dialog>
    </Section>
  );
}

const CatRow = ({ c, onEdit }: { c: Category; onEdit: (c: Category) => void }) => (
  <button className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left hover:bg-surface-raised" onClick={() => onEdit(c)}>
    <span className={c.archived ? "text-muted line-through" : ""}>{c.name}</span>
    <span className="text-xs text-muted">{c.nature === "need" ? "Need" : c.nature === "want" ? "Want" : ""}</span>
  </button>
);

function CategoryForm({ cat, categories, onDone }: { cat: Partial<Category>; categories: Category[]; onDone: () => void }) {
  const [f, setF] = useState({ name: cat.name ?? "", kind: cat.kind ?? "expense", parentId: cat.parentId ?? "", nature: cat.nature ?? "", archived: cat.archived ?? false });
  const [del, setDel] = useState(false);
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = { name: f.name, kind: f.kind, parentId: f.parentId || null, nature: f.nature || null, archived: f.archived };
      if (await act.run(() => (cat.id ? api(`/api/v1/cashflow/categories/${cat.id}`, { method: "PATCH", body }) : api("/api/v1/cashflow/categories", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Inside"><Select value={f.parentId} onChange={(e) => setF({ ...f, parentId: e.target.value })}><option value="">Top level</option>{categories.filter((c) => !c.parentId && c.kind === f.kind && c.id !== cat.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        {f.kind === "expense" && <Field label="Need or want"><Select value={f.nature} onChange={(e) => setF({ ...f, nature: e.target.value })}><option value="">Not set</option><option value="need">Need</option><option value="want">Want</option></Select></Field>}
      </div>
      {cat.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} /> Archived (hidden from pickers)</label>}
      <div className="flex justify-between">
        {cat.id && !cat.system ? <Button type="button" variant="ghost" onClick={() => setDel(true)}>Delete</Button> : <span />}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title={`Delete ${cat.name}?`} text="Entries in it become uncategorised. Archive it instead to keep them grouped." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/cashflow/categories/${cat.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}

function Favourites({ profile, look }: { profile: FinanceProfile; look: ReturnType<typeof useLookups> }) {
  const [f, setF] = useState({ name: "", amount: "", accountId: "", categoryId: "" });
  const act = useAction();
  const cur = look.accounts.find((a) => a.id === f.accountId)?.currency ?? profile.reportingCurrency;
  const save = async (favourites: FinanceProfile["favourites"]) => (await act.run(() => api("/api/v1/cashflow/profile", { method: "PATCH", body: { favourites } }))) && look.reload();
  return (
    <Section title="Quick Expense favourites" text="One tap in Quick Expense. Leave the amount empty to type it each time.">
      <ErrorNote error={act.error} />
      <div className="flex flex-wrap gap-2">{profile.favourites.map((x) => <Chip key={x.id}>{x.name}{x.amountMinor ? ` · ${money(x.amountMinor, look.accounts.find((a) => a.id === x.accountId)?.currency ?? profile.reportingCurrency)}` : ""} <button type="button" aria-label={`Remove ${x.name}`} onClick={() => void save(profile.favourites.filter((y) => y.id !== x.id))}>×</button></Chip>)}</div>
      <form className="grid grid-cols-2 gap-2 md:grid-cols-5" onSubmit={(e) => {
        e.preventDefault();
        if (!f.name.trim()) return;
        void save([...profile.favourites, { id: `fav${Date.now().toString(36)}`, name: f.name.trim(), amountMinor: f.amount ? parseMoney(f.amount, cur) : null, accountId: f.accountId || null, categoryId: f.categoryId || null, payee: f.name.trim() }]);
        setF({ name: "", amount: "", accountId: "", categoryId: "" });
      }}>
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Coffee" /></Field>
        <Field label="Amount"><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Account"><Select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}><option value="">Last used</option>{look.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Category"><Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">—</option><CategoryOptions categories={look.categories} kind="expense" /></Select></Field>
        <div className="flex items-end"><Button variant="secondary" disabled={act.busy}>Add</Button></div>
      </form>
    </Section>
  );
}

function Watchlist({ profile, categories, onSaved }: { profile: FinanceProfile; categories: Category[]; onSaved: () => unknown }) {
  const [f, setF] = useState({ kind: "category" as "category" | "payee", key: "", limit: "" });
  const act = useAction();
  const cur = profile.reportingCurrency;
  const save = async (watchlist: FinanceProfile["watchlist"]) => (await act.run(() => api("/api/v1/cashflow/profile", { method: "PATCH", body: { watchlist } }))) && onSaved();
  return (
    <Section title="Watchlist" text={`A monthly limit on a category or payee, shown in Insights (in ${cur}).`}>
      <ErrorNote error={act.error} />
      <ul className="flex flex-col gap-1 text-sm">{profile.watchlist.map((w, i) => <li key={i} className="flex justify-between"><span>{w.kind === "category" ? catName(categories, w.key) : w.key} · {money(w.limitMinor, cur)}</span><button className="font-medium text-primary hover:underline" onClick={() => void save(profile.watchlist.filter((_, j) => j !== i))}>Remove</button></li>)}</ul>
      <form className="grid grid-cols-2 gap-2 md:grid-cols-4" onSubmit={(e) => {
        e.preventDefault();
        const limitMinor = parseMoney(f.limit, cur);
        if (!f.key || !limitMinor) return act.setError("Choose what to watch and a limit.");
        void save([...profile.watchlist, { kind: f.kind, key: f.key, limitMinor }]);
        setF({ ...f, key: "", limit: "" });
      }}>
        <Field label="Watch"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as "category" | "payee", key: "" })}><option value="category">Category</option><option value="payee">Payee</option></Select></Field>
        {f.kind === "category" ? <Field label="Category"><Select value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })}><option value="">Choose…</option><CategoryOptions categories={categories} kind="expense" /></Select></Field> : <Field label="Payee"><Input value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} /></Field>}
        <Field label="Monthly limit"><Input inputMode="decimal" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} /></Field>
        <div className="flex items-end"><Button variant="secondary" disabled={act.busy}>Add</Button></div>
      </form>
    </Section>
  );
}

function Tags() {
  const { data, reload } = useLoad<{ items: Tag[] }>("/api/v1/cashflow/tags");
  const act = useAction();
  return (
    <Section title="Tags" text="Tags are added as you type them on a transaction. Removing a tag takes it off every entry.">
      <ErrorNote error={act.error} />
      {!data?.items.length ? <p className="text-sm text-muted">No tags yet.</p> : (
        <div className="flex flex-wrap gap-2">{data.items.map((t) => <Chip key={t.id}>#{t.name} · {t.uses} <button type="button" aria-label={`Remove tag ${t.name}`} onClick={async () => (await act.run(() => api(`/api/v1/cashflow/tags/${t.id}`, { method: "DELETE" }))) && reload()}>×</button></Chip>)}</div>
      )}
    </Section>
  );
}

function Recipients() {
  const { data, reload } = useLoad<{ items: Recipient[] }>("/api/v1/cashflow/recipients");
  const [edit, setEdit] = useState<Partial<Recipient> | null>(null);
  return (
    <Section title="Recipients" text="People and accounts you send money to abroad, for the Send money home history.">
      <div><Button variant="secondary" onClick={() => setEdit({ kind: "family" })}>Add recipient</Button></div>
      <ul className="flex flex-col gap-1 text-sm">{(data?.items ?? []).map((r) => <li key={r.id}><button className="font-medium text-primary hover:underline" onClick={() => setEdit(r)}>{r.name}</button> <span className="text-xs text-muted">{r.kind}{r.country ? ` · ${r.country}` : ""}{r.currency ? ` · ${r.currency}` : ""}{r.archived ? " · archived" : ""}</span></li>)}</ul>
      <Dialog open={!!edit} title={edit?.id ? "Edit recipient" : "Add recipient"} onClose={() => setEdit(null)}>
        {edit && <RecipientForm r={edit} onDone={() => { setEdit(null); void reload(); }} />}
      </Dialog>
    </Section>
  );
}

function RecipientForm({ r, onDone }: { r: Partial<Recipient>; onDone: () => void }) {
  const [f, setF] = useState({ name: r.name ?? "", kind: r.kind ?? "family", country: r.country ?? "", currency: r.currency ?? "", note: r.note ?? "", archived: r.archived ?? false });
  const [del, setDel] = useState(false);
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = { name: f.name, kind: f.kind, country: f.country.toUpperCase() || null, currency: f.currency || null, note: f.note || null, archived: f.archived };
      if (await act.run(() => (r.id ? api(`/api/v1/cashflow/recipients/${r.id}`, { method: "PATCH", body }) : api("/api/v1/cashflow/recipients", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Who"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind })}>{RECIPIENT_KINDS.map((k) => <option key={k} value={k}>{k === "own" ? "My own account" : k[0].toUpperCase() + k.slice(1)}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Country code" hint="Two letters, such as IN"><Input maxLength={2} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} /></Field>
        <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}><option value="">—</option>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
      </div>
      <Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      {r.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} /> Archived</label>}
      <div className="flex justify-between">
        {r.id ? <Button type="button" variant="ghost" onClick={() => setDel(true)}>Delete</Button> : <span />}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title={`Delete ${r.name}?`} text="Past transfers keep their amounts but lose the name." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/cashflow/recipients/${r.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}
