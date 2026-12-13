"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { TxnList } from "@/contract/cashflow";
import type { Expense, Place, Trip, TripDetail } from "@/contract/travel";
import { EXPENSE_CATEGORIES, TRANSPORT_KINDS, TRIP_STATUS } from "@/contract/travel";
import type { IdDocument } from "@/contract/vault";
import { api } from "@/lib/api-client";
import { Alert, Button, Chip, Dialog, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Attachments } from "@/modules/files/ui/attachments";
import { Confirm, ErrorNote, Meter, PageHead, RankBars, Stat, Tabs, cx, fmtDate, fmtMoney, fromMinor, newId, shiftDate, toMinor, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { CHECKLIST_TEMPLATES } from "../checklists.g";
import { checklistProgress, daysBetween, mapAppLink } from "../logic";
import { CURRENCIES, countryName } from "./shared";
import { useLookups } from "@/modules/cashflow/ui/shared";
import { TxnForm } from "@/modules/cashflow/ui/txn-form";

type Tab = "overview" | "itinerary" | "bookings" | "budget" | "checklist" | "documents";
type Save = (patch: Partial<Trip>) => Promise<void>;

export function TripView({ id }: { id: string }) {
  const router = useRouter();
  const { data, error, reload, setData } = useLoad<TripDetail>(`/api/v1/travel/trips/${id}/summary`);
  const places = useLoad<{ items: Place[] }>("/api/v1/travel/places");
  const act = useAction();
  const [tab, setTab] = useState<Tab>("overview");
  const [complete, setComplete] = useState(false);
  const [del, setDel] = useState(false);
  const [opts, setOpts] = useState({ markVisited: true, addMilestone: true });

  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const trip = data.trip;
  const save: Save = async (patch) => {
    setData({ ...data, trip: { ...trip, ...patch } });
    // Reload either way: on failure it puts back what the server still has.
    await act.run(() => api<Trip>(`/api/v1/travel/trips/${id}`, { method: "PATCH", body: patch }));
    void reload();
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title={trip.name}
        actions={
          <>
            <Link href="/travel">
              <Button variant="secondary">Back</Button>
            </Link>
            {trip.status !== "completed" && <Button onClick={() => setComplete(true)}>Complete trip</Button>}
          </>
        }
      >
        <p className="text-sm text-muted">
          {fmtDate(trip.startDate)} – {fmtDate(trip.endDate)} · {daysBetween(trip.startDate, trip.endDate) + 1} days · <span className="capitalize">{trip.status}</span>
          {trip.milestoneId && (
            <>
              {" · "}
              <Link className="underline" href={`/journey?milestone=${trip.milestoneId}`}>
                in My Journey
              </Link>
            </>
          )}
        </p>
        <Tabs
          value={tab}
          onChange={setTab}
          options={[
            { value: "overview", label: "Overview" },
            { value: "itinerary", label: "Itinerary" },
            { value: "bookings", label: "Bookings" },
            { value: "budget", label: "Budget" },
            { value: "checklist", label: "Checklists" },
            { value: "documents", label: "Documents" },
          ]}
        />
      </PageHead>
      <ErrorNote error={act.error} />
      {tab === "overview" && <OverviewTab key={trip.updatedAt} trip={trip} detail={data} allPlaces={places.data?.items ?? []} save={save} onDelete={() => setDel(true)} />}
      {tab === "itinerary" && <ItineraryTab trip={trip} places={data.places} save={save} />}
      {tab === "bookings" && <BookingsTab trip={trip} save={save} />}
      {tab === "budget" && <BudgetTab detail={data} save={save} reload={reload} />}
      {tab === "checklist" && <ChecklistTab trip={trip} save={save} />}
      {tab === "documents" && <DocumentsTab trip={trip} save={save} />}

      <Dialog open={complete} title="Complete trip" error={act.error} onClose={() => { act.setError(null); setComplete(false); }}>
        <div className="flex flex-col gap-3 text-sm">
          {data.places.length > 0 && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={opts.markVisited} onChange={(e) => setOpts({ ...opts, markVisited: e.target.checked })} />
              {data.places.length === 1 ? `Mark ${data.places[0].name} as visited` : `Mark its ${data.places.length} places as visited`}
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={opts.addMilestone} onChange={(e) => setOpts({ ...opts, addMilestone: e.target.checked })} /> Add it to My Journey as a travel milestone
          </label>
          <div className="flex justify-end">
            <Button
              onClick={async () => {
                await act.run(() => api(`/api/v1/travel/trips/${id}/complete`, { method: "POST", body: { ...opts, today: todayLocal() } }));
                setComplete(false);
                void reload();
              }}
            >
              Complete
            </Button>
          </div>
        </div>
      </Dialog>
      <Confirm
        open={del}
        title="Delete trip"
        text={`Delete “${trip.name}” with its expenses and checklists? Its Calendar entries are removed.`}
        onClose={() => setDel(false)}
        onConfirm={async () => {
          if (await act.run(() => api(`/api/v1/travel/trips/${id}`, { method: "DELETE" }))) router.push("/travel");
        }}
      />
    </div>
  );
}

function OverviewTab({ trip, detail, allPlaces, save, onDelete }: { trip: Trip; detail: TripDetail; allPlaces: Place[]; save: Save; onDelete: () => void }) {
  const [f, setF] = useState({ name: trip.name, startDate: trip.startDate, endDate: trip.endDate, status: trip.status, notes: trip.notes });
  const [link, setLink] = useState({ label: "", url: "" });
  const cl = checklistProgress(trip.checklists);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Spent" value={fmtMoney(detail.budget.spent, trip.currency)} sub={detail.budget.budget != null ? `of ${fmtMoney(detail.budget.budget, trip.currency)}` : "No budget set"} />
        <Stat label="Destinations" value={detail.places.length} />
        <Stat label="Bookings" value={trip.transport.length + trip.reservations.length} />
        <Stat label="Checklist" value={cl.total ? `${cl.done} / ${cl.total}` : "—"} />
      </div>
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Field label="Name">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Starts">
            <Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
          </Field>
          <Field label="Ends">
            <Input type="date" min={f.startDate} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
          </Field>
          <Field label="Status">
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Trip["status"] })}>
              {TRIP_STATUS.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Notes">
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={trip.reminders} onChange={(e) => save({ reminders: e.target.checked })} /> Remind me a week and a day before
        </label>
        <div className="flex justify-between">
          <Button variant="ghost" onClick={onDelete}>
            Delete trip
          </Button>
          <Button onClick={() => save(f)}>Save</Button>
        </div>
      </section>
      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
        <h2 className="font-semibold">Destinations</h2>
        <ul className="flex flex-wrap gap-2">
          {detail.places.map((p) => (
            <li key={p.id}>
              <Chip>
                {p.name}
                {p.kind !== "country" && ` · ${countryName(p.country)}`}{" "}
                <button aria-label={`Remove ${p.name}`} onClick={() => save({ placeIds: trip.placeIds.filter((x) => x !== p.id) })}>
                  ✕
                </button>
              </Chip>
            </li>
          ))}
        </ul>
        <Select aria-label="Add a destination" value="" onChange={(e) => e.target.value && save({ placeIds: [...trip.placeIds, e.target.value] })}>
          <option value="">Add a destination…</option>
          {allPlaces
            .filter((p) => !trip.placeIds.includes(p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({countryName(p.country)})
              </option>
            ))}
        </Select>
      </section>
      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
        <h2 className="font-semibold">Links</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {trip.links.map((l, i) => (
            <li key={i} className="flex justify-between">
              <a className="underline" href={l.url} target="_blank" rel="noreferrer">
                {l.label || l.url}
              </a>
              <button onClick={() => save({ links: trip.links.filter((_, j) => j !== i) })}>Remove</button>
            </li>
          ))}
        </ul>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ links: [...trip.links, link] });
            setLink({ label: "", url: "" });
          }}
        >
          <Input aria-label="Link name" placeholder="Name" value={link.label} onChange={(e) => setLink({ ...link, label: e.target.value })} />
          <Input aria-label="Link address" type="url" required placeholder="https://" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} className="flex-1" />
          <Button variant="secondary">Add link</Button>
        </form>
      </section>
    </div>
  );
}

const EMPTY_ITEM = { time: "", title: "", placeId: "", notes: "", link: "" };

function ItineraryTab({ trip, places, save }: { trip: Trip; places: Place[]; save: Save }) {
  const days = Array.from({ length: Math.min(370, daysBetween(trip.startDate, trip.endDate) + 1) }, (_, i) => shiftDate(trip.startDate, i));
  const [adding, setAdding] = useState<string | null>(null);
  const [item, setItem] = useState(EMPTY_ITEM);
  const dayOf = (date: string) => trip.itinerary.find((d) => d.date === date)?.items ?? [];
  const setDay = (date: string, items: Trip["itinerary"][number]["items"]) =>
    save({ itinerary: [...trip.itinerary.filter((d) => d.date !== date), { date, items }].filter((d) => d.items.length).sort((a, b) => a.date.localeCompare(b.date)) });
  const placeName = (id: string | null | undefined) => places.find((p) => p.id === id)?.name;
  return (
    <div className="flex flex-col gap-3">
      {days.map((date, i) => (
        <section key={date} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">
              Day {i + 1} · {fmtDate(date, { weekday: "short", day: "numeric", month: "short" })}
            </h2>
            <Button
              variant="ghost"
              onClick={() => {
                setAdding(date);
                setItem(EMPTY_ITEM);
              }}
            >
              Add
            </Button>
          </div>
          {dayOf(date).length === 0 ? (
            <p className="text-sm text-muted">Nothing planned.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {[...dayOf(date)]
                .sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99"))
                .map((it) => (
                  <li key={it.id} className="flex justify-between gap-2">
                    <span>
                      <span className="tabular-nums text-muted">{it.time ?? "—"}</span> {it.title}
                      {placeName(it.placeId) && <span className="text-muted"> · {placeName(it.placeId)}</span>}
                      {it.link && (
                        <>
                          {" · "}
                          <a className="underline" href={it.link} target="_blank" rel="noreferrer">
                            link
                          </a>
                        </>
                      )}
                      {it.notes && <span className="block text-xs text-muted">{it.notes}</span>}
                    </span>
                    <button aria-label={`Remove ${it.title}`} onClick={() => setDay(date, dayOf(date).filter((x) => x.id !== it.id))}>
                      ✕
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </section>
      ))}
      <Dialog open={!!adding} title="Add to the itinerary" onClose={() => setAdding(null)}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void setDay(adding!, [...dayOf(adding!), { id: newId(), title: item.title, time: item.time || null, placeId: item.placeId || null, notes: item.notes, link: item.link || null }]);
            setAdding(null);
          }}
        >
          <div className="grid grid-cols-[1fr_3fr] gap-2">
            <Field label="Time">
              <Input type="time" value={item.time} onChange={(e) => setItem({ ...item, time: e.target.value })} />
            </Field>
            <Field label="What">
              <Input required value={item.title} onChange={(e) => setItem({ ...item, title: e.target.value })} />
            </Field>
          </div>
          <Field label="Place">
            <Select value={item.placeId} onChange={(e) => setItem({ ...item, placeId: e.target.value })}>
              <option value="">None</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Link">
            <Input type="url" value={item.link} onChange={(e) => setItem({ ...item, link: e.target.value })} />
          </Field>
          <Field label="Notes">
            <Textarea value={item.notes} onChange={(e) => setItem({ ...item, notes: e.target.value })} />
          </Field>
          <div className="flex justify-end">
            <Button>Add</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

type Form = Record<string, string>;
const TextField = ({ label, f, k, set, ...rest }: { label: string; f: Form; k: string; set: (f: Form) => void } & React.ComponentProps<typeof Input>) => (
  <Field label={label}>
    <Input {...rest} value={f[k] ?? ""} onChange={(e) => set({ ...f, [k]: e.target.value })} />
  </Field>
);

function BookingsTab({ trip, save }: { trip: Trip; save: Save }) {
  const [t, setT] = useState<Form | null>(null);
  const [r, setR] = useState<Form | null>(null);
  const transport = [...trip.transport].sort((a, b) => `${a.departDate}${a.departTime}`.localeCompare(`${b.departDate}${b.departTime}`));
  const reservations = [...trip.reservations].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Getting there and around</h2>
          <Button variant="ghost" onClick={() => setT({ kind: "flight", departDate: trip.startDate })}>
            Add
          </Button>
        </div>
        {transport.length === 0 ? (
          <p className="text-sm text-muted">No transport added.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {transport.map((x) => (
              <li key={x.id} className="flex justify-between gap-2">
                <span>
                  <span className="capitalize">{x.kind}</span> {x.from && `${x.from} → `}
                  {x.to} · {fmtDate(x.departDate)} {x.departTime}
                  {x.carrier && ` · ${x.carrier} ${x.number}`}
                  {x.reference && <span className="block text-xs text-muted">Booking reference {x.reference}</span>}
                </span>
                <button aria-label="Remove" onClick={() => save({ transport: trip.transport.filter((y) => y.id !== x.id) })}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Stays and reservations</h2>
          <Button variant="ghost" onClick={() => setR({ kind: "hotel", date: trip.startDate, endDate: trip.endDate })}>
            Add
          </Button>
        </div>
        {reservations.length === 0 ? (
          <p className="text-sm text-muted">No reservations added.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {reservations.map((x) => (
              <li key={x.id} className="flex justify-between gap-2">
                <span>
                  {x.name} <span className="text-muted capitalize">({x.kind})</span> · {fmtDate(x.date)}
                  {x.endDate && ` – ${fmtDate(x.endDate)}`}
                  {x.address && (
                    <a className="block text-xs underline" target="_blank" rel="noreferrer" href={mapAppLink("google", { name: x.address })}>
                      {x.address}
                    </a>
                  )}
                  {x.reference && <span className="block text-xs text-muted">Reference {x.reference}</span>}
                </span>
                <button aria-label="Remove" onClick={() => save({ reservations: trip.reservations.filter((y) => y.id !== x.id) })}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="text-xs text-muted">Departures and check-ins appear in your Calendar.</p>
      <Dialog open={!!t} title="Add transport" onClose={() => setT(null)}>
        {t && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save({
                transport: [
                  ...trip.transport,
                  { id: newId(), kind: t.kind as Trip["transport"][number]["kind"], from: t.from ?? "", to: t.to ?? "", departDate: t.departDate, departTime: t.departTime || null, arriveDate: t.arriveDate || null, arriveTime: t.arriveTime || null, carrier: t.carrier ?? "", number: t.number ?? "", reference: t.reference ?? "", notes: "" },
                ],
              });
              setT(null);
            }}
          >
            <Field label="Kind">
              <Select value={t.kind} onChange={(e) => setT({ ...t, kind: e.target.value })}>
                {TRANSPORT_KINDS.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <TextField label="From" f={t} k="from" set={setT} />
              <TextField label="To" f={t} k="to" set={setT} required />
              <TextField label="Departs" f={t} k="departDate" set={setT} type="date" required />
              <TextField label="Time" f={t} k="departTime" set={setT} type="time" />
              <TextField label="Arrives" f={t} k="arriveDate" set={setT} type="date" />
              <TextField label="Time" f={t} k="arriveTime" set={setT} type="time" />
              <TextField label="Carrier" f={t} k="carrier" set={setT} />
              <TextField label="Number" f={t} k="number" set={setT} />
            </div>
            <TextField label="Booking reference" f={t} k="reference" set={setT} />
            <div className="flex justify-end">
              <Button>Add</Button>
            </div>
          </form>
        )}
      </Dialog>
      <Dialog open={!!r} title="Add reservation" onClose={() => setR(null)}>
        {r && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save({
                reservations: [
                  ...trip.reservations,
                  { id: newId(), kind: r.kind as Trip["reservations"][number]["kind"], name: r.name, date: r.date, endDate: r.endDate || null, reference: r.reference ?? "", address: r.address ?? "", link: r.link || null, notes: "" },
                ],
              });
              setR(null);
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <Field label="Kind">
                <Select value={r.kind} onChange={(e) => setR({ ...r, kind: e.target.value })}>
                  {["hotel", "rental", "activity", "restaurant", "other"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </Select>
              </Field>
              <TextField label="Name" f={r} k="name" set={setR} required />
              <TextField label="From" f={r} k="date" set={setR} type="date" required />
              <TextField label="Until" f={r} k="endDate" set={setR} type="date" />
            </div>
            <TextField label="Address" f={r} k="address" set={setR} />
            <TextField label="Reference" f={r} k="reference" set={setR} />
            <TextField label="Link" f={r} k="link" set={setR} type="url" />
            <div className="flex justify-end">
              <Button>Add</Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

function BudgetTab({ detail, save, reload }: { detail: TripDetail; save: Save; reload: () => Promise<void> }) {
  const { trip, budget, expenses } = detail;
  const cur = trip.currency;
  const today = todayLocal();
  const [plan, setPlan] = useState(false);
  const [b, setB] = useState({
    currency: cur,
    budget: fromMinor(trip.budget, cur),
    alertPct: String(trip.alertPct),
    cats: Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, fromMinor(trip.categoryBudgets[c], cur)])) as Record<string, string>,
  });
  const [ex, setEx] = useState<Form | null>(null);
  const [delEx, setDelEx] = useState<Expense | null>(null);
  const [toCash, setToCash] = useState<Expense | null>(null);
  const act = useAction();
  const currencies = [...new Set([cur, ...CURRENCIES])];
  // Entries already in Cashflow: one added from an expense takes the expense's id, so it can't be added twice.
  const cash = useLoad<TxnList>(`/api/v1/cashflow/transactions?tripId=${trip.id}&limit=500`);
  const inCash = new Set((cash.data?.items ?? []).map((t) => t.id));
  return (
    <div className="flex flex-col gap-4">
      <ErrorNote error={act.error} />
      {budget.alert !== "none" && <Alert tone="error">{budget.alert === "over" ? "Over budget." : `${budget.progress}% of the budget spent.`}</Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Budget" value={fmtMoney(budget.budget, cur)} />
        <Stat label="Spent (your share)" value={fmtMoney(budget.spent, cur)} />
        <Stat label="Remaining" value={fmtMoney(budget.remaining, cur)} />
        <Stat label="Per day left" value={fmtMoney(budget.dailyAllowance, cur)} />
      </div>
      {budget.budget != null && budget.progress != null && <Meter label="Budget used (%)" value={budget.progress} target={100} unit="%" />}
      <RankBars title={`Planned and spent by category (${cur})`} format={(v) => fmtMoney(v, cur)} rows={budget.byCategory.map((c) => ({ label: c.category, value: c.actual, target: c.planned }))} />
      {budget.otherCurrencies.length > 0 && (
        <section className="rounded-2xl border border-border bg-surface p-4 text-sm">
          <h2 className="font-medium">Other currencies</h2>
          <p className="text-xs text-muted">No exchange rate yet, so these are totalled separately. Add a rate in <Link className="underline" href="/cashflow/settings#rates">Cashflow settings</Link>.</p>
          <ul className="mt-2">
            {budget.otherCurrencies.map((o) => (
              <li key={o.currency}>{fmtMoney(o.spent, o.currency)}</li>
            ))}
          </ul>
        </section>
      )}
      {!!budget.converted?.length && (
        <p className="text-xs text-muted">
          Converted into {cur} at each day&apos;s rate: {budget.converted.map((c) => `${fmtMoney(c.spent, c.currency)} = ${fmtMoney(c.inTripCurrency, cur)}`).join(", ")}.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setEx({ date: today < trip.startDate ? trip.startDate : today > trip.endDate ? trip.endDate : today, category: "food", currency: cur })}>Add expense</Button>
        <Button variant="secondary" onClick={() => setPlan(true)}>
          Set budget
        </Button>
      </div>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Expenses</h2>
        {expenses.length === 0 ? (
          <EmptyState>No expenses yet.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th>Date</th>
                <th>What</th>
                <th>Category</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Your share</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {[...expenses]
                .sort((a, b2) => b2.date.localeCompare(a.date))
                .map((e) => (
                  <tr key={e.id} className="border-t border-border">
                    <td className="py-1">{fmtDate(e.date, { day: "numeric", month: "short" })}</td>
                    <td>{e.description || "—"}</td>
                    <td className="capitalize">{e.category}</td>
                    <td className="text-right tabular-nums">{fmtMoney(e.amount, e.currency)}</td>
                    <td className="text-right tabular-nums">{e.personalShare != null ? fmtMoney(e.personalShare, e.currency) : "all"}</td>
                    <td className="text-right whitespace-nowrap">
                      {cash.data && (inCash.has(e.id) ? (
                        <Link className="mr-2 text-xs underline" href={`/cashflow/transactions?trip=${trip.id}`}>In Cashflow</Link>
                      ) : (
                        <button className="mr-2 text-xs underline" onClick={() => setToCash(e)}>Add to Cashflow</button>
                      ))}
                      <button aria-label="Delete expense" onClick={() => setDelEx(e)}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </section>
      <Dialog open={!!toCash} title="Add to Cashflow" onClose={() => setToCash(null)}>
        {toCash && <AddToCashflow expense={toCash} trip={trip} onDone={() => { setToCash(null); void cash.reload(); }} />}
      </Dialog>
      <Dialog open={plan} title="Trip budget" error={act.error} onClose={() => { act.setError(null); setPlan(false); }}>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const typed = Object.entries(b.cats).filter(([, v]) => v.trim());
            const bad = typed.find(([, v]) => toMinor(v, b.currency) == null);
            if (bad) return act.setError(`Enter a number for ${bad[0]}.`);
            if (b.budget.trim() && toMinor(b.budget, b.currency) == null) return act.setError("Enter a number for the total budget.");
            const categoryBudgets = Object.fromEntries(typed.map(([k, v]) => [k, toMinor(v, b.currency)]).filter(([, v]) => v !== 0));
            await save({ currency: b.currency, budget: b.budget ? toMinor(b.budget, b.currency) : null, alertPct: Number(b.alertPct) || 80, categoryBudgets });
            setPlan(false);
          }}
        >
          <div className="grid grid-cols-3 gap-2">
            <Field label="Currency">
              <Select value={b.currency} onChange={(e) => setB({ ...b, currency: e.target.value })}>
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="Total budget">
              <Input inputMode="decimal" value={b.budget} onChange={(e) => setB({ ...b, budget: e.target.value })} />
            </Field>
            <Field label="Warn at (%)">
              <Input type="number" min={1} max={200} value={b.alertPct} onChange={(e) => setB({ ...b, alertPct: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {EXPENSE_CATEGORIES.map((c) => (
              <Field key={c} label={c[0].toUpperCase() + c.slice(1)}>
                <Input inputMode="decimal" value={b.cats[c]} onChange={(e) => setB({ ...b, cats: { ...b.cats, [c]: e.target.value } })} />
              </Field>
            ))}
          </div>
          <div className="flex justify-end">
            <Button>Save</Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={!!ex} title="Add expense" error={act.error} onClose={() => { act.setError(null); setEx(null); }}>
        {ex && (
          <form
            className="flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const amount = toMinor(ex.amount ?? "", ex.currency);
              if (amount == null) return act.setError("Enter an amount.");
              const share = ex.share?.trim() ? toMinor(ex.share, ex.currency) : null;
              if (ex.share?.trim() && share == null) return act.setError("Enter your share as a number, or leave it empty.");
              if (share != null && share > amount) return act.setError("Your share can't be more than the amount.");
              const body = { tripId: trip.id, date: ex.date, category: ex.category, description: ex.description ?? "", amount, currency: ex.currency, personalShare: share };
              if (await act.run(() => api("/api/v1/travel/expenses", { method: "POST", body }))) {
                setEx(null);
                void reload();
              }
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <TextField label="Date" f={ex} k="date" set={setEx} type="date" required />
              <Field label="Category">
                <Select value={ex.category} onChange={(e) => setEx({ ...ex, category: e.target.value })}>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <TextField label="Amount" f={ex} k="amount" set={setEx} inputMode="decimal" required />
              <Field label="Currency">
                <Select value={ex.currency} onChange={(e) => setEx({ ...ex, currency: e.target.value })}>
                  {currencies.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <TextField label="What" f={ex} k="description" set={setEx} />
            <TextField label="Your share, if shared (leave empty if it was all yours)" f={ex} k="share" set={setEx} inputMode="decimal" />
            <div className="flex justify-end">
              <Button disabled={act.busy}>Add</Button>
            </div>
          </form>
        )}
      </Dialog>
      <Confirm
        open={!!delEx}
        title="Delete expense"
        text="Delete this expense?"
        onClose={() => setDelEx(null)}
        onConfirm={async () => {
          await act.run(() => api(`/api/v1/travel/expenses/${delEx!.id}`, { method: "DELETE" }));
          setDelEx(null);
          void reload();
        }}
      />
    </div>
  );
}

function ChecklistTab({ trip, save }: { trip: Trip; save: Save }) {
  const [text, setText] = useState<Record<string, string>>({});
  const setList = (id: string, items: Trip["checklists"][number]["items"]) => save({ checklists: trip.checklists.map((c) => (c.id === id ? { ...c, items } : c)) });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label="Add a checklist from a template"
          value=""
          onChange={(e) => {
            const tpl = CHECKLIST_TEMPLATES.find((x) => x.id === e.target.value);
            if (tpl) void save({ checklists: [...trip.checklists, { id: newId(), name: tpl.name, items: tpl.items.map((x) => ({ id: newId(), text: x, done: false, group: "" })) }] });
          }}
        >
          <option value="">Add from a template…</option>
          {CHECKLIST_TEMPLATES.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </Select>
        <Button variant="secondary" onClick={() => save({ checklists: [...trip.checklists, { id: newId(), name: "Checklist", items: [] }] })}>
          Empty checklist
        </Button>
      </div>
      {trip.checklists.length === 0 && <EmptyState>No checklists yet. Start from a packing or documents template.</EmptyState>}
      {trip.checklists.map((c) => (
        <section key={c.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">
              {c.name}{" "}
              <span className="text-sm font-normal text-muted">
                {c.items.filter((i) => i.done).length} / {c.items.length}
              </span>
            </h2>
            <button className="text-sm underline" onClick={() => save({ checklists: trip.checklists.filter((x) => x.id !== c.id) })}>
              Remove list
            </button>
          </div>
          <ul className="flex flex-col gap-1">
            {c.items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 text-sm">
                <label className={cx("flex items-center gap-2", i.done && "text-muted line-through")}>
                  <input type="checkbox" checked={i.done} onChange={() => setList(c.id, c.items.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)))} />
                  {i.text}
                </label>
                <button aria-label={`Remove ${i.text}`} onClick={() => setList(c.id, c.items.filter((x) => x.id !== i.id))}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text[c.id]) return;
              void setList(c.id, [...c.items, { id: newId(), text: text[c.id], done: false, group: "" }]);
              setText({ ...text, [c.id]: "" });
            }}
          >
            <Input aria-label="New item" placeholder="Add an item" value={text[c.id] ?? ""} onChange={(e) => setText({ ...text, [c.id]: e.target.value })} className="flex-1" />
            <Button variant="secondary">Add</Button>
          </form>
        </section>
      ))}
    </div>
  );
}

function DocumentsTab({ trip, save }: { trip: Trip; save: Save }) {
  const ids = useLoad<{ documents: IdDocument[] }>("/api/v1/ids");
  const docs = (ids.data?.documents ?? []).filter((d) => !d.deletedAt);
  const linked = docs.filter((d) => trip.idDocIds.includes(d.id));
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
        <h2 className="font-semibold">Passports and visas</h2>
        <p className="text-xs text-muted">Links to documents in My IDs. Nothing is copied; their details stay encrypted there.</p>
        <ul className="flex flex-col gap-1 text-sm">
          {linked.map((d) => {
            const expiresSoon = !!d.expiryDate && !d.lifetime && d.expiryDate < shiftDate(trip.endDate, 180);
            return (
              <li key={d.id} className="flex items-center justify-between gap-2">
                <span>
                  <Link className="underline" href={`/ids?doc=${d.id}`}>
                    {d.label}
                  </Link>{" "}
                  <span className="text-muted">({countryName(d.country)})</span>
                  {d.expiryDate && <span className="text-muted"> · expires {fmtDate(d.expiryDate)}</span>} {expiresSoon && <Chip tone="danger">expires within 6 months of the trip</Chip>}
                </span>
                <button aria-label="Unlink" onClick={() => save({ idDocIds: trip.idDocIds.filter((x) => x !== d.id) })}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
        {docs.length > 0 ? (
          <Select aria-label="Link a document" value="" onChange={(e) => e.target.value && save({ idDocIds: [...trip.idDocIds, e.target.value] })}>
            <option value="">Link a document from My IDs…</option>
            {docs
              .filter((d) => !trip.idDocIds.includes(d.id))
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} ({countryName(d.country)})
                </option>
              ))}
          </Select>
        ) : (
          <p className="text-sm text-muted">No documents in My IDs yet.</p>
        )}
      </section>
      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
        <h2 className="font-semibold">Tickets, bookings and photos</h2>
        <Attachments module="trip" recordId={trip.id} />
      </section>
    </div>
  );
}

/** A trip expense as a Cashflow entry. It takes the expense's id, so it is added once. */
function AddToCashflow({ expense, trip, onDone }: { expense: Expense; trip: Trip; onDone: () => void }) {
  const look = useLookups();
  if (look.error) return <ErrorNote error={look.error} />;
  if (!look.ready || !look.profile) return <p className="text-sm text-muted">Loading…</p>;
  return (
    <TxnForm
      profile={look.profile}
      accounts={look.accounts}
      categories={look.categories}
      defaults={{
        id: expense.id,
        type: "expense",
        date: expense.date,
        tripId: trip.id,
        payee: expense.description || undefined,
        note: `${trip.name} (${expense.category})`,
        amount: fromMinor(expense.personalShare ?? expense.amount, expense.currency),
        accountId: look.accounts.find((a) => a.currency === expense.currency && !a.archived)?.id,
      }}
      onDone={onDone}
    />
  );
}
