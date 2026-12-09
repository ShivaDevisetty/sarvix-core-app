"use client";

import { useState } from "react";
import type { ParsedMapLink, Place } from "@/contract/travel";
import { PLACE_STATUS } from "@/contract/travel";
import { api } from "@/lib/api-client";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { ErrorNote, useAction } from "@/modules/life/ui/kit";
import { WORLD } from "../world.g";
import { STATUS_LABEL } from "./map";

export const COUNTRIES = [...WORLD.countries].map((c) => ({ code: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
export const countryName = (code: string) => WORLD.countries.find((c) => c.id === code)?.name ?? code;
export const CURRENCIES = ["EUR", "USD", "GBP", "INR", "JPY", "AUD", "CAD", "CHF", "CNY", "SGD", "AED", "THB", "NZD", "ZAR", "SEK", "NOK", "DKK", "MXN", "BRL", "KRW"];

export function PlaceForm({ place, onDone }: { place: Partial<Place>; onDone: (p: Place) => void }) {
  const [f, setF] = useState({
    kind: place.kind ?? "city",
    name: place.name ?? "",
    country: place.country ?? "",
    lat: place.lat != null ? String(place.lat) : "",
    lng: place.lng != null ? String(place.lng) : "",
    status: place.status ?? "wishlist",
    notes: place.notes ?? "",
    link: "",
  });
  const act = useAction();
  const fromLink = async () => {
    const r = await act.run(() => api<ParsedMapLink>(`/api/v1/travel/parse-link?url=${encodeURIComponent(f.link)}`));
    if (!r) return;
    if (r.lat == null && !r.name) return act.setError("No place found in that link. Short links (maps.app.goo.gl) need opening first; copy the full link.");
    setF({ ...f, name: f.name || r.name || "", lat: r.lat != null ? String(r.lat) : f.lat, lng: r.lng != null ? String(r.lng) : f.lng, kind: f.kind === "country" ? "point" : f.kind });
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = {
        kind: f.kind,
        name: f.kind === "country" ? countryName(f.country) : f.name,
        country: f.country,
        lat: f.kind === "country" || !f.lat ? null : Number(f.lat),
        lng: f.kind === "country" || !f.lng ? null : Number(f.lng),
        status: f.status,
        notes: f.notes,
        ...(f.link && !place.id ? { links: [{ label: "Map", url: f.link }] } : {}),
      };
      const p = await act.run(() => (place.id ? api<Place>(`/api/v1/travel/places/${place.id}`, { method: "PATCH", body }) : api<Place>("/api/v1/travel/places", { method: "POST", body })));
      if (p) onDone(p);
    }}>
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Kind"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind })}><option value="country">Country</option><option value="city">City</option><option value="point">Place of interest</option></Select></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as typeof f.status })}>{PLACE_STATUS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select></Field>
      </div>
      <Field label="Country"><Select required value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}><option value="">Choose…</option>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
      {f.kind !== "country" && (
        <>
          <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <div className="flex items-end gap-2">
            <div className="flex-1"><Field label="Google or Apple Maps link" hint="Paste a link to fill in the position."><Input type="url" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></Field></div>
            <Button type="button" variant="secondary" disabled={!f.link} onClick={fromLink}>Read link</Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Latitude"><Input type="number" step="any" min={-90} max={90} value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} /></Field>
            <Field label="Longitude"><Input type="number" step="any" min={-180} max={180} value={f.lng} onChange={(e) => setF({ ...f, lng: e.target.value })} /></Field>
          </div>
        </>
      )}
      <Field label="Notes"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}
