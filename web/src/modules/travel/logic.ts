import type { Expense, Trip, TripBudget } from "@/contract/travel";

/**
 * Pure Travel logic shared by the server, the web app and (ported) Flutter.
 * contract/test-vectors/travel.json holds the cases both platforms must pass.
 */

// --- Map projection --------------------------------------------------------------
// Natural Earth projection (public-domain formula), scaled to a 1000-wide frame.
// The country shapes in contract/world-110m.json were drawn with this same
// function, so pins placed with it line up on both platforms.

function naturalEarthRaw(lambda: number, phi: number): [number, number] {
  const p2 = phi * phi;
  const p4 = p2 * p2;
  return [
    lambda * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4))),
    phi * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4))),
  ];
}

export const MAP_WIDTH = 1000;
const HALF_X = naturalEarthRaw(Math.PI, 0)[0];
const HALF_Y = naturalEarthRaw(0, Math.PI / 2)[1];
const SCALE = MAP_WIDTH / (2 * HALF_X);
export const MAP_HEIGHT = Math.round(2 * HALF_Y * SCALE);

/** Map coordinates (0..MAP_WIDTH, 0..MAP_HEIGHT, y down) for a latitude and longitude. */
export function project(lat: number, lng: number): { x: number; y: number } {
  const [x, y] = naturalEarthRaw((lng * Math.PI) / 180, (lat * Math.PI) / 180);
  return { x: Math.round((MAP_WIDTH / 2 + x * SCALE) * 10) / 10, y: Math.round((MAP_HEIGHT / 2 - y * SCALE) * 10) / 10 };
}

// --- Map links ---------------------------------------------------------------------

const num = (v: string | undefined | null) => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const valid = (lat: number | null, lng: number | null) => lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/**
 * Reads coordinates and a place name from a pasted Google Maps or Apple Maps
 * link. Short links (maps.app.goo.gl) carry nothing until opened, so they come
 * back with null coordinates and are kept as plain links.
 */
export function parseMapLink(raw: string): { provider: "google" | "apple" | "other"; lat: number | null; lng: number | null; name: string | null } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { provider: "other", lat: null, lng: null, name: null };
  }
  const host = url.hostname.toLowerCase();
  const provider = host.includes("apple.com") ? "apple" : host.includes("google.") || host.includes("goo.gl") ? "google" : "other";
  const text = decodeURIComponent(url.pathname + url.search + url.hash).replace(/\+/g, " ");
  let lat: number | null = null;
  let lng: number | null = null;

  const pair = (s: string | null) => {
    const m = s?.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
    return m ? [num(m[1]), num(m[2])] : [null, null];
  };

  // Google: !3dLAT!4dLNG is the place itself; @LAT,LNG is the viewport centre.
  const bang = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  const at = text.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (bang) [lat, lng] = [num(bang[1]), num(bang[2])];
  else if (at) [lat, lng] = [num(at[1]), num(at[2])];
  for (const key of ["ll", "q", "query", "destination", "daddr", "sll", "center"]) {
    if (valid(lat, lng)) break;
    [lat, lng] = pair(url.searchParams.get(key));
  }
  if (!valid(lat, lng)) [lat, lng] = [null, null];

  let name: string | null = null;
  const place = url.pathname.match(/\/maps\/place\/([^/]+)/);
  if (place) name = decodeURIComponent(place[1]).replace(/\+/g, " ");
  else {
    const q = url.searchParams.get(provider === "apple" ? "q" : "query") ?? url.searchParams.get("q") ?? url.searchParams.get("name");
    if (q && pair(q)[0] == null) name = q;
  }
  if (provider === "apple" && url.searchParams.get("name")) name = url.searchParams.get("name");
  return { provider, lat, lng, name: name?.trim() || null };
}

/** Links that open a place or directions in the person's chosen map app. */
export function mapAppLink(app: "google" | "apple" | "system", place: { lat?: number | null; lng?: number | null; name: string }, directions = false): string {
  const coords = place.lat != null && place.lng != null ? `${place.lat},${place.lng}` : null;
  const q = encodeURIComponent(coords ?? place.name);
  if (app === "apple") return directions ? `https://maps.apple.com/?daddr=${q}` : `https://maps.apple.com/?q=${encodeURIComponent(place.name)}${coords ? `&ll=${coords}` : ""}`;
  if (app === "system" && coords) return `geo:${coords}?q=${q}`;
  return directions ? `https://www.google.com/maps/dir/?api=1&destination=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`;
}

// --- Budget ------------------------------------------------------------------------

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * The trip budget in its own currency. `today` sets the days left for the
 * daily allowance. `toTrip` converts an expense's share into the trip
 * currency at the stored Cashflow rate (ADR 0020); expenses it can't convert
 * (no rate yet), or all of them when it's left out, are listed apart.
 */
export function tripBudget<E extends Pick<Expense, "amount" | "currency" | "category" | "personalShare">>(trip: Pick<Trip, "currency" | "budget" | "categoryBudgets" | "startDate" | "endDate" | "alertPct">, expenses: E[], today: string, toTrip?: (e: E, share: number) => number | null): TripBudget {
  const share = (e: E) => e.personalShare ?? e.amount;
  const inTrip = new Map<E, number>();
  const converted = new Map<string, { spent: number; inTripCurrency: number }>();
  for (const e of expenses) {
    if (e.currency === trip.currency) inTrip.set(e, share(e));
    else if (toTrip) {
      const v = toTrip(e, share(e));
      if (v == null) continue;
      inTrip.set(e, v);
      const c = converted.get(e.currency) ?? { spent: 0, inTripCurrency: 0 };
      c.spent += share(e);
      c.inTripCurrency += v;
      converted.set(e.currency, c);
    }
  }
  const spent = [...inTrip.values()].reduce((a, v) => a + v, 0);
  const actualBy = new Map<string, number>();
  for (const [e, v] of inTrip) actualBy.set(e.category, (actualBy.get(e.category) ?? 0) + v);
  const categories = new Set([...Object.keys(trip.categoryBudgets ?? {}), ...actualBy.keys()]);
  const byCategory = [...categories].sort().map((category) => ({
    category,
    planned: (trip.categoryBudgets as Record<string, number> | undefined)?.[category] ?? null,
    actual: actualBy.get(category) ?? 0,
  }));

  const others = new Map<string, { spent: number; byCategory: Record<string, number> }>();
  for (const e of expenses.filter((x) => x.currency !== trip.currency && !inTrip.has(x))) {
    const t = others.get(e.currency) ?? { spent: 0, byCategory: {} };
    t.spent += share(e);
    t.byCategory[e.category] = (t.byCategory[e.category] ?? 0) + share(e);
    others.set(e.currency, t);
  }

  const budget = trip.budget ?? null;
  const remaining = budget == null ? null : budget - spent;
  const progress = budget ? Math.round((spent / budget) * 1000) / 10 : null;
  const start = today < trip.startDate ? trip.startDate : today;
  const daysLeft = today > trip.endDate ? 0 : daysBetween(start, trip.endDate) + 1;
  const dailyAllowance = remaining == null || daysLeft <= 0 ? null : Math.floor(Math.max(remaining, 0) / daysLeft);
  const alert = progress == null ? "none" : progress >= 100 ? "over" : progress >= trip.alertPct ? "near" : "none";
  return {
    currency: trip.currency,
    budget,
    spent,
    remaining,
    progress,
    dailyAllowance,
    byCategory,
    otherCurrencies: [...others.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, t]) => ({ currency, ...t })),
    alert,
    ...(toTrip ? { converted: [...converted.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, c]) => ({ currency, ...c })) } : {}),
  };
}

/** Status a trip shows on a given day, unless it was completed or cancelled. */
export function tripPhase(trip: Pick<Trip, "startDate" | "endDate" | "status">, today: string): "upcoming" | "current" | "past" {
  if (trip.status === "completed" || trip.status === "cancelled" || trip.endDate < today) return "past";
  return trip.startDate <= today ? "current" : "upcoming";
}

/** Checklist progress across every list of a trip. */
export function checklistProgress(lists: Array<{ items: Array<{ done: boolean }> }>) {
  const items = lists.flatMap((l) => l.items);
  return { done: items.filter((i) => i.done).length, total: items.length };
}
