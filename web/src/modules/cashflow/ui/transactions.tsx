"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Txn, TxnCreated, TxnList, TxnType } from "@/contract/cashflow";
import { TXN_LABELS, TXN_TYPES } from "@/contract/cashflow";
import { api, messageOf } from "@/lib/api-client";
import { Attachments } from "@/modules/files/ui/attachments";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, todayLocal, useAction } from "@/modules/life/ui/kit";
import { TxnRows } from "./overview";
import { Amount, CashflowNav, CategoryOptions, PrivacyProvider, money, parseMoney, typed, useLookups } from "./shared";
import { TxnForm } from "./txn-form";

const EDITABLE = new Set(["expense", "income", "recurring", "refund"]);

export function TransactionsView() {
  const search = useSearchParams();
  const look = useLookups();
  const [filters, setFilters] = useState({
    q: search.get("q") ?? "",
    accountId: search.get("account") ?? "",
    categoryId: search.get("category") ?? "",
    type: (search.get("type") ?? "") as TxnType | "",
    tag: search.get("tag") ?? "",
    from: search.get("from") ?? "",
    to: search.get("to") ?? "",
    deleted: false,
    tripId: search.get("trip") ?? "",
  });
  const [list, setList] = useState<TxnList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Txn | null>(null);
  const [adding, setAdding] = useState(false);
  const act = useAction();

  const query = useCallback(
    (cursor?: string) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) if (v && k !== "deleted") p.set(k, String(v));
      if (filters.deleted) p.set("deleted", "1");
      if (cursor) p.set("cursor", cursor);
      return `/api/v1/cashflow/transactions?${p}`;
    },
    [filters],
  );
  const load = useCallback(async () => {
    try {
      setList(await api<TxnList>(query()));
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [query]);
  useEffect(() => {
    const t = setTimeout(() => void load(), filters.q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, filters.q]);
  const more = async () => {
    if (!list?.nextCursor) return;
    const next = await act.run(() => api<TxnList>(query(list.nextCursor!)));
    if (next) setList({ ...next, items: [...list.items, ...next.items] });
  };
  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const bulk = async (action: string, extra: Record<string, unknown> = {}) => {
    const r = await act.run(() => api("/api/v1/cashflow/transactions/bulk", { method: "POST", body: { ids: [...selected], action, ...extra } }));
    if (r) {
      setSelected(new Set());
      void load();
    }
  };
  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, ...patch }));
  const cur = list?.currency ?? look.profile?.reportingCurrency ?? "INR";

  return (
    <PrivacyProvider on={look.profile?.privacyMode ?? false}>
      <div className="flex flex-col gap-4">
        <PageHead title="Transactions" actions={<>
          <a href={`/api/v1/cashflow/export?format=csv${filters.from ? `&from=${filters.from}` : ""}${filters.to ? `&to=${filters.to}` : ""}`}><Button variant="secondary">Export CSV</Button></a>
          <Button onClick={() => setAdding(true)} disabled={!look.ready}>Add transaction</Button>
        </>}>
          <CashflowNav />
        </PageHead>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Field label="Search"><Input type="search" value={filters.q} onChange={(e) => set({ q: e.target.value })} placeholder="Payee, note, tag" /></Field>
          <Field label="Account"><Select value={filters.accountId} onChange={(e) => set({ accountId: e.target.value })}><option value="">All</option>{look.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
          <Field label="Category"><Select value={filters.categoryId} onChange={(e) => set({ categoryId: e.target.value })}><option value="">All</option><CategoryOptions categories={look.categories} /></Select></Field>
          <Field label="Type"><Select value={filters.type} onChange={(e) => set({ type: e.target.value as TxnType })}><option value="">All</option>{TXN_TYPES.map((t) => <option key={t} value={t}>{TXN_LABELS[t]}</option>)}</Select></Field>
          <Field label="From"><Input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} /></Field>
          <Field label="To"><Input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} /></Field>
          <Field label="Tag"><Input value={filters.tag} onChange={(e) => set({ tag: e.target.value })} /></Field>
          <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={filters.deleted} onChange={(e) => set({ deleted: e.target.checked })} /> Recently deleted</label>
        </div>
        <ErrorNote error={error ?? act.error} />
        {list && (
          <p className="text-sm text-muted">
            Income <Amount minor={list.totals.income} currency={cur} /> · Spending <Amount minor={list.totals.expense} currency={cur} /> · Net <Amount minor={list.totals.net} currency={cur} sign />
            <span className="block text-xs">Totals in {cur}; transfers, lending and other people&apos;s part of splits are left out.</span>
          </p>
        )}
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2 text-sm" role="toolbar" aria-label="Selected entries">
            <span>{selected.size} selected</span>
            {filters.deleted ? (
              <Button variant="secondary" onClick={() => bulk("restore")}>Restore</Button>
            ) : (
              <>
                <Select aria-label="Set category" value="" onChange={(e) => e.target.value && bulk("categorise", { categoryId: e.target.value })}><option value="">Set category…</option><CategoryOptions categories={look.categories} /></Select>
                <Button variant="secondary" onClick={() => { const tag = prompt("Tag to add"); if (tag) void bulk("tag", { tag }); }}>Add tag</Button>
                <Button variant="secondary" onClick={() => bulk("reconcile")}>Mark reconciled</Button>
                <Button variant="danger" onClick={() => bulk("delete")}>Delete</Button>
              </>
            )}
            <Button variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        )}
        {list ? <TxnRows txns={list.items} categories={look.categories} accounts={look.accounts} selected={selected} onSelect={toggle} onOpen={setOpen} /> : !error && <p className="text-sm text-muted">Loading…</p>}
        {list?.nextCursor && <Button variant="secondary" onClick={more} disabled={act.busy}>Load more</Button>}
      </div>
      <Dialog open={adding} title="Add transaction" onClose={() => setAdding(false)}>
        {adding && look.profile && <TxnForm profile={look.profile} accounts={look.accounts} categories={look.categories} defaults={filters.tripId ? { tripId: filters.tripId } : {}} onDone={() => { setAdding(false); void load(); void look.reload(); }} />}
      </Dialog>
      <Dialog open={!!open} title="Transaction" onClose={() => setOpen(null)}>
        {open && <TxnDetail txn={open} look={look} onDone={() => { setOpen(null); void load(); }} />}
      </Dialog>
    </PrivacyProvider>
  );
}

function TxnDetail({ txn, look, onDone }: { txn: Txn; look: ReturnType<typeof useLookups>; onDone: () => void }) {
  const editable = EDITABLE.has(txn.type) && txn.role === "main";
  const [f, setF] = useState({
    date: txn.date,
    amount: typed(txn.amountMinor.replace("-", ""), txn.currency),
    payee: txn.payee ?? "",
    categoryId: txn.categoryId ?? "",
    note: txn.note ?? "",
    tags: txn.tags.join(", "),
    received: typed(txn.amountMinor, txn.currency),
    receivedOn: todayLocal(),
  });
  const [del, setDel] = useState(false);
  const act = useAction();
  const [detail, setDetail] = useState<TxnCreated | null>(null);
  useEffect(() => {
    void api<TxnCreated>(`/api/v1/cashflow/transactions/${txn.id}`).then(setDetail).catch(() => {});
  }, [txn.id]);
  const inTransit = txn.status === "in_transit" || detail?.related.some((r) => r.status === "in_transit");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: Record<string, unknown> = {
      date: f.date,
      payee: f.payee || null,
      note: f.note || null,
      tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
    };
    if (txn.role === "main" || txn.role === "fee") body.categoryId = f.categoryId || null;
    if (editable && !txn.lines.length) body.amountMinor = parseMoney(f.amount, txn.currency);
    if (await act.run(() => api(`/api/v1/cashflow/transactions/${txn.id}`, { method: "PATCH", body }))) onDone();
  };
  if (txn.deletedAt) {
    return (
      <div className="flex flex-col gap-3">
        <ErrorNote error={act.error} />
        <p className="text-sm">This entry is in Recently deleted.</p>
        <Button onClick={async () => (await act.run(() => api(`/api/v1/cashflow/transactions/${txn.id}/restore`, { method: "POST" }))) && onDone()}>Restore</Button>
      </div>
    );
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={save}>
      <ErrorNote error={act.error} />
      <p className="text-sm text-muted">
        {TXN_LABELS[txn.type as "expense"]} · <Amount minor={txn.amountMinor} currency={txn.currency} sign />
        {txn.currency !== txn.reportingCurrency && <> · {money(txn.reportingMinor, txn.reportingCurrency)} at {txn.rate}</>}
      </p>
      {detail && detail.related.length > 0 && (
        <ul className="rounded-xl border border-border p-2 text-xs text-muted">
          {detail.related.map((r) => <li key={r.id}>{r.role === "fee" ? "Fee" : r.role === "in" ? "Received" : "Linked"}: {money(r.amountMinor, r.currency)}{r.status === "in_transit" ? " (in transit)" : ""}</li>)}
        </ul>
      )}
      {txn.lines.length > 0 && <ul className="text-xs text-muted">{txn.lines.map((l, i) => <li key={i}>{l.kind === "interest" ? "Interest" : l.kind === "principal" ? "Principal" : (l.label ?? l.kind)}: {money(l.amountMinor, txn.currency)}</li>)}</ul>}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={`Amount (${txn.currency})`} hint={editable ? undefined : "Linked entries keep their amount. Delete and add again to change it."}>
          <Input inputMode="decimal" disabled={!editable || txn.lines.length > 0} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
      </div>
      <Field label="Payee"><Input value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} /></Field>
      {(txn.role === "main" || txn.role === "fee") && (
        <Field label="Category"><Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">Uncategorised</option><CategoryOptions categories={look.categories} /></Select></Field>
      )}
      <Field label="Tags"><Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
      <Field label="Note"><Textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      {inTransit && (
        <fieldset className="flex flex-col gap-2 rounded-xl border border-border p-3">
          <legend className="px-1 text-sm">Money in transit</legend>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Arrived on"><Input type="date" value={f.receivedOn} onChange={(e) => setF({ ...f, receivedOn: e.target.value })} /></Field>
            <Field label="Amount that arrived" hint="Leave as is if unchanged"><Input inputMode="decimal" value={f.received} onChange={(e) => setF({ ...f, received: e.target.value })} /></Field>
          </div>
          <Button type="button" variant="secondary" onClick={async () => {
            const leg = detail?.related.find((r) => r.status === "in_transit") ?? txn;
            const amountMinor = parseMoney(f.received, leg.currency);
            if (await act.run(() => api(`/api/v1/cashflow/transactions/${txn.id}/receive`, { method: "POST", body: { date: f.receivedOn, amountMinor } }))) onDone();
          }}>Mark received</Button>
        </fieldset>
      )}
      {txn.role === "main" && <Attachments module="transaction" recordId={txn.id} />}
      <div className="flex justify-between">
        <Button type="button" variant="danger" onClick={() => setDel(true)}>Delete</Button>
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm open={del} title="Delete this entry?" text="It moves to Recently deleted with any entries recorded with it, such as the other side of a transfer." onClose={() => setDel(false)} onConfirm={async () => {
        setDel(false);
        if (await act.run(() => api(`/api/v1/cashflow/transactions/${txn.id}`, { method: "DELETE" }))) onDone();
      }} />
    </form>
  );
}
