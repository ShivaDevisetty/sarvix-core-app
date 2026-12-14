"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { Place, Trip, TravelOverview, TravelPrefs } from "@/contract/travel";
import { PLACE_STATUS } from "@/contract/travel";
import { api } from "@/lib/api-client";
import { Button, Chip, Dialog, EmptyState, Field, Input, Select } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, Stat, Tabs, fmtDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { mapAppLink } from "../logic";
import { STATUS_LABEL, WorldMap } from "./map";
import { COUNTRIES, CURRENCIES, PlaceForm, countryName } from "./shared";

export function TravelOverviewView() {
  const router = useRouter();
  const { data, error, reload, setData } = useLoad<TravelOverview>("/api/v1/travel/overview");
  const act = useAction();
  const [place, setPlace] = useState<Partial<Place> | null>(null);
  const [del, setDel] = useState<Place | null>(null);
  const [newTrip, setNewTrip] = useState(false);
  const [settings, setSettings] = useState(false);
  const [view, setView] = useState<"map" | "list">("map");
  const saveView = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const prefs = data.prefs;
  const setPrefs = async (patch: Partial<TravelPrefs>) => {
    setData({ ...data, prefs: { ...prefs, ...patch } });
    await act.run(() => api("/api/v1/travel/prefs", { method: "PATCH", body: patch }));
  };
  const onView = (v: NonNullable<TravelPrefs["view"]>) => {
    if (saveView.current) clearTimeout(saveView.current);
    saveView.current = setTimeout(() => void api("/api/v1/travel/prefs", { method: "PATCH", body: { view: v } }).catch(() => {}), 800);
  };
  const byCountry = (code: string) => data.places.find((p) => p.kind === "country" && p.country === code);

  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Travel" actions={<>
        <Link href="/travel/history"><Button variant="secondary">History</Button></Link>
        <Button variant="secondary" onClick={() => setSettings(true)}>Settings</Button>
        <Button variant="secondary" onClick={() => setPlace({ status: "wishlist", kind: "city" })}>Add place</Button>
        <Button onClick={() => setNewTrip(true)}>New trip</Button>
      </>} />
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Countries visited" value={data.stats.countries} />
        <Stat label="Cities visited" value={data.stats.cities} />
        <Stat label="Trips completed" value={data.stats.trips} />
        <Stat label="On the wishlist" value={data.stats.wishlist} />
      </div>
      {(data.current.length > 0 || data.upcoming.length > 0) && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{data.current.length ? "Now and next" : "Coming up"}</h2>
          <TripList trips={[...data.current, ...data.upcoming]} today={todayLocal()} />
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={view} onChange={setView} options={[{ value: "map", label: "Map" }, { value: "list", label: "List" }]} />
        <div className="flex flex-wrap gap-3 text-sm" role="group" aria-label="Show">
          {PLACE_STATUS.map((s) => (
            <label key={s} className="flex items-center gap-1.5">
              <input type="checkbox" checked={prefs.filters.includes(s)} onChange={(e) => setPrefs({ filters: e.target.checked ? [...prefs.filters, s] : prefs.filters.filter((x) => x !== s) })} />
              {STATUS_LABEL[s]}
            </label>
          ))}
        </div>
      </div>
      {view === "map" ? (
        <WorldMap
          places={data.places}
          filters={prefs.filters}
          view={prefs.view}
          onViewChange={onView}
          onSelectPlace={(p) => setPlace(p)}
          onSelectCountry={(code) => setPlace(byCountry(code) ?? { kind: "country", country: code, status: "wishlist" })}
        />
      ) : (
        <PlaceTable places={data.places.filter((p) => prefs.filters.includes(p.status))} mapApp={prefs.mapApp} onEdit={setPlace} onDelete={setDel} />
      )}
      <Dialog open={!!place} title={place?.id ? place.name ?? "Place" : "Add place"} onClose={() => setPlace(null)}>
        {place && (
          <div className="flex flex-col gap-4">
            {place.id && place.visits && place.visits.length > 0 && (
              <div className="text-sm"><p className="font-medium">Visits</p><ul className="text-muted">{place.visits.map((v, i) => <li key={i}>{fmtDate(v.start)}{v.end ? ` – ${fmtDate(v.end)}` : ""}{v.tripId && <> · <Link className="font-medium text-primary hover:underline" href={`/travel/trips/${v.tripId}`}>trip</Link></>}</li>)}</ul></div>
            )}
            {place.id && (place.lat != null || place.name) && (
              <div className="flex gap-2 text-sm">
                <a className="font-medium text-primary hover:underline" target="_blank" rel="noreferrer" href={mapAppLink(prefs.mapApp, { name: place.name!, lat: place.lat, lng: place.lng })}>Open in maps</a>
                <a className="font-medium text-primary hover:underline" target="_blank" rel="noreferrer" href={mapAppLink(prefs.mapApp, { name: place.name!, lat: place.lat, lng: place.lng }, true)}>Directions</a>
              </div>
            )}
            <PlaceForm key={place.id ?? place.country ?? "new"} place={place} onDone={() => { setPlace(null); void reload(); }} />
            {place.id && <Button variant="ghost" onClick={() => { setDel(place as Place); setPlace(null); }}>Delete place</Button>}
          </div>
        )}
      </Dialog>
      <Confirm open={!!del} title="Delete place" text={`Delete ${del?.name}? Trips that include it keep their other places.`} onClose={() => setDel(null)} onConfirm={async () => { await act.run(() => api(`/api/v1/travel/places/${del!.id}`, { method: "DELETE" })); setDel(null); void reload(); }} />
      <Dialog open={newTrip} title="New trip" onClose={() => setNewTrip(false)}>
        <NewTrip places={data.places} onDone={(t) => router.push(`/travel/trips/${t.id}`)} />
      </Dialog>
      <Dialog open={settings} title="Travel settings" onClose={() => setSettings(false)}>
        <div className="flex flex-col gap-3">
          <Field label="Open places in"><Select value={prefs.mapApp} onChange={(e) => setPrefs({ mapApp: e.target.value as TravelPrefs["mapApp"] })}><option value="google">Google Maps</option><option value="apple">Apple Maps</option><option value="system">The device&apos;s map app</option></Select></Field>
          <Field label="Home country"><Select value={prefs.homeCountry ?? ""} onChange={(e) => setPrefs({ homeCountry: e.target.value || null })}><option value="">Not set</option>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
          <a className="text-sm font-medium text-primary hover:underline" href="/api/v1/travel/export" download>Download all Travel data (JSON)</a>
        </div>
      </Dialog>
    </div>
  );
}

export function TripList({ trips, today }: { trips: Trip[]; today: string }) {
  if (!trips.length) return <EmptyState>No trips here yet.</EmptyState>;
  return (
    <ul className="grid gap-2 md:grid-cols-2">
      {trips.map((t) => (
        <li key={t.id}>
          <Link href={`/travel/trips/${t.id}`} className="flex flex-col gap-1 card p-4 hover:bg-surface-raised">
            <span className="flex items-center justify-between gap-2"><span className="font-medium">{t.name}</span><Chip tone={t.status === "completed" ? "primary" : t.status === "cancelled" ? "danger" : "default"}>{t.startDate <= today && t.endDate >= today && t.status !== "cancelled" ? "now" : t.status}</Chip></span>
            <span className="text-sm text-muted">{fmtDate(t.startDate)} – {fmtDate(t.endDate)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function PlaceTable({ places, mapApp, onEdit, onDelete }: { places: Place[]; mapApp: TravelPrefs["mapApp"]; onEdit: (p: Place) => void; onDelete: (p: Place) => void }) {
  if (!places.length) return <EmptyState>No places yet. Add the countries and cities you have been to, or want to see.</EmptyState>;
  const sorted = [...places].sort((a, b) => countryName(a.country).localeCompare(countryName(b.country)) || a.name.localeCompare(b.name));
  return (
    <div className="overflow-x-auto card">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted"><tr><th className="p-2">Place</th><th>Country</th><th>Status</th><th>Visits</th><th /></tr></thead>
        <tbody>
          {sorted.map((p) => (
            <tr key={p.id} className="border-t border-border">
              <td className="p-2"><button className="font-medium text-primary hover:underline" onClick={() => onEdit(p)}>{p.name}</button></td>
              <td>{countryName(p.country)}</td>
              <td><span className="inline-flex items-center gap-1.5"><span className="travel-map inline-block size-2.5 rounded-sm" style={{ background: `var(--map-${p.status})` }} aria-hidden />{STATUS_LABEL[p.status]}</span></td>
              <td>{p.visits.length || "—"}</td>
              <td className="text-right">
                {p.kind !== "country" && <a className="mr-2 underline" target="_blank" rel="noreferrer" href={mapAppLink(mapApp, p)}>Map</a>}
                <button className="mr-2 underline" onClick={() => onDelete(p)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NewTrip({ places, onDone }: { places: Place[]; onDone: (t: Trip) => void }) {
  const today = todayLocal();
  const [f, setF] = useState({ name: "", startDate: today, endDate: today, currency: "EUR", placeIds: [] as string[] });
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const t = await act.run(() => api<Trip>("/api/v1/travel/trips", { method: "POST", body: f }));
      if (t) onDone(t);
    }}>
      <ErrorNote error={act.error} />
      <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Starts"><Input type="date" required value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value, endDate: f.endDate < e.target.value ? e.target.value : f.endDate })} /></Field>
        <Field label="Ends"><Input type="date" required min={f.startDate} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
        <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
      </div>
      {places.length > 0 && (
        <fieldset className="flex max-h-48 flex-col gap-1 overflow-y-auto text-sm">
          <legend className="mb-1 font-medium">Destinations</legend>
          {places.map((p) => (
            <label key={p.id} className="flex items-center gap-2"><input type="checkbox" checked={f.placeIds.includes(p.id)} onChange={(e) => setF({ ...f, placeIds: e.target.checked ? [...f.placeIds, p.id] : f.placeIds.filter((x) => x !== p.id) })} />{p.name} <span className="text-muted">({countryName(p.country)})</span></label>
          ))}
        </fieldset>
      )}
      <div className="flex justify-end"><Button disabled={act.busy}>Create trip</Button></div>
    </form>
  );
}
