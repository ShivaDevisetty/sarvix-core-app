"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { Place, TravelPrefs } from "@/contract/travel";
import { PLACE_STATUS } from "@/contract/travel";
import { Button } from "@/components/ui";
import { MAP_HEIGHT, MAP_WIDTH, project } from "../logic";
import { WORLD } from "../world.g";

/**
 * The map behind Travel (docs/adr/0016). Anything that renders places and
 * reports the view through these props can replace it (Google Maps later).
 */
export type MapViewProps = {
  places: Place[];
  filters: TravelPrefs["filters"];
  view: TravelPrefs["view"];
  onViewChange?: (view: NonNullable<TravelPrefs["view"]>) => void;
  onSelectCountry?: (code: string, name: string) => void;
  onSelectPlace?: (place: Place) => void;
};

type View = NonNullable<TravelPrefs["view"]>;
const HOME: View = { x: 0, y: 0, k: 1 };
const RANK = { visited: 3, planned: 2, wishlist: 1 } as const;
export const STATUS_LABEL = { visited: "Visited", planned: "Planned", wishlist: "Wishlist" } as const;
const fill = (s: Place["status"] | undefined) => (s ? `var(--map-${s})` : "var(--map-land)");
const clamp = (v: View): View => {
  const k = Math.min(40, Math.max(1, v.k));
  const w = MAP_WIDTH / k;
  const h = MAP_HEIGHT / k;
  return { k, x: Math.min(MAP_WIDTH - w, Math.max(0, v.x)), y: Math.min(MAP_HEIGHT - h, Math.max(0, v.y)) };
};

export function WorldMap({ places, filters, view, onViewChange, onSelectCountry, onSelectPlace }: MapViewProps) {
  const [v, setV] = useState<View>(view ?? HOME);
  const [hover, setHover] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [me, setMe] = useState<{ x: number; y: number } | null>(null);
  const [locError, setLocError] = useState<string | null>(null);
  const drag = useRef<{ px: number; py: number; v: View; moved: boolean } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const shown = useMemo(() => places.filter((p) => filters.includes(p.status)), [places, filters]);

  const countryStatus = useMemo(() => {
    const m = new Map<string, Place["status"]>();
    for (const p of shown) {
      const cur = m.get(p.country);
      if (!cur || RANK[p.status] > RANK[cur]) m.set(p.country, p.status);
    }
    return m;
  }, [shown]);
  const pins = shown.filter((p) => p.kind !== "country" && p.lat != null && p.lng != null);

  const commit = useCallback((next: View) => { const c = clamp(next); setV(c); onViewChange?.(c); }, [onViewChange]);
  const zoomAt = (factor: number, cx = v.x + MAP_WIDTH / v.k / 2, cy = v.y + MAP_HEIGHT / v.k / 2) => {
    const k = Math.min(40, Math.max(1, v.k * factor));
    commit({ k, x: cx - (cx - v.x) * (v.k / k), y: cy - (cy - v.y) * (v.k / k) });
  };
  const toMap = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: v.x + ((clientX - r.left) / r.width) * (MAP_WIDTH / v.k), y: v.y + ((clientY - r.top) / r.height) * (MAP_HEIGHT / v.k) };
  };
  const fitAll = () => {
    const boxes = [
      ...WORLD.countries.filter((c) => countryStatus.has(c.id)).map((c) => c.box),
      ...pins.map((p) => { const q = project(p.lat!, p.lng!); return [q.x, q.y, q.x, q.y] as [number, number, number, number]; }),
    ];
    if (!boxes.length) return commit(HOME);
    const [x0, y0, x1, y1] = boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
    const pad = 20;
    const k = Math.min(MAP_WIDTH / (x1 - x0 + pad * 2), MAP_HEIGHT / (y1 - y0 + pad * 2), 12);
    commit({ k, x: (x0 + x1) / 2 - MAP_WIDTH / k / 2, y: (y0 + y1) / 2 - MAP_HEIGHT / k / 2 });
  };
  const locate = () => {
    setLocError(null);
    if (!navigator.geolocation) return setLocError("Location is not available in this browser.");
    navigator.geolocation.getCurrentPosition(
      (pos) => { const q = project(pos.coords.latitude, pos.coords.longitude); setMe(q); commit({ k: 6, x: q.x - MAP_WIDTH / 12, y: q.y - MAP_HEIGHT / 12 }); },
      () => setLocError("Location permission was not given."),
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  };
  const r = 5 / Math.sqrt(v.k);
  const hovered = hover ? WORLD.countries.find((c) => c.id === hover) : null;

  return (
    <div className={full ? "travel-map fixed inset-0 z-50 flex flex-col gap-2 bg-background p-3" : "travel-map flex flex-col gap-2"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-3 text-sm" aria-label="Legend">
          {PLACE_STATUS.map((s) => (
            <li key={s} className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm" style={{ background: fill(s) }} aria-hidden />{STATUS_LABEL[s]}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-1">
          <Button variant="secondary" aria-label="Zoom in" onClick={() => zoomAt(1.6)}>+</Button>
          <Button variant="secondary" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.6)}>−</Button>
          <Button variant="secondary" onClick={fitAll}>Fit all</Button>
          <Button variant="secondary" onClick={() => commit(HOME)}>Reset</Button>
          <Button variant="secondary" onClick={locate}>Recenter on me</Button>
          <Button variant="secondary" onClick={() => setFull(!full)}>{full ? "Exit full screen" : "Full screen"}</Button>
        </div>
      </div>
      {locError && <p className="text-xs text-danger">{locError}</p>}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-surface" style={full ? { flex: 1 } : { aspectRatio: `${MAP_WIDTH} / ${MAP_HEIGHT}`, maxHeight: "75vh" }}>
        <svg
          ref={svg}
          viewBox={`${v.x} ${v.y} ${MAP_WIDTH / v.k} ${MAP_HEIGHT / v.k}`}
          className="h-full w-full touch-none select-none"
          role="img"
          aria-label="World map of your places"
          onWheel={(e) => { const p = toMap(e.clientX, e.clientY); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, p.x, p.y); }}
          onPointerDown={(e) => { drag.current = { px: e.clientX, py: e.clientY, v, moved: false }; }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const rect = svg.current!.getBoundingClientRect();
            const dx = ((e.clientX - d.px) / rect.width) * (MAP_WIDTH / d.v.k);
            const dy = ((e.clientY - d.py) / rect.height) * (MAP_HEIGHT / d.v.k);
            if (Math.abs(e.clientX - d.px) + Math.abs(e.clientY - d.py) > 4) d.moved = true;
            setV(clamp({ ...d.v, x: d.v.x - dx, y: d.v.y - dy }));
          }}
          onPointerUp={() => { if (drag.current?.moved) onViewChange?.(v); setTimeout(() => (drag.current = null)); }}
          onPointerLeave={() => { if (drag.current?.moved) onViewChange?.(v); drag.current = null; }}
        >
          <rect x={0} y={0} width={MAP_WIDTH} height={MAP_HEIGHT} className="fill-surface" />
          {WORLD.countries.map((c) => (
            <path
              key={c.id}
              d={c.d}
              fill={fill(countryStatus.get(c.id))}
              className="stroke-surface"
              strokeWidth={0.6 / v.k}
              opacity={hover && hover !== c.id ? 0.85 : 1}
              onMouseEnter={() => setHover(c.id)}
              onMouseLeave={() => setHover(null)}
              onClick={() => !drag.current?.moved && onSelectCountry?.(c.id, c.name)}
            >
              <title>{c.name}{countryStatus.get(c.id) ? ` · ${STATUS_LABEL[countryStatus.get(c.id)!]}` : ""}</title>
            </path>
          ))}
          {pins.map((p) => {
            const q = project(p.lat!, p.lng!);
            return (
              <circle key={p.id} cx={q.x} cy={q.y} r={r} fill={fill(p.status)} className="cursor-pointer stroke-surface" strokeWidth={1.5 / Math.sqrt(v.k)} onClick={() => !drag.current?.moved && onSelectPlace?.(p)}>
                <title>{p.name} · {STATUS_LABEL[p.status]}</title>
              </circle>
            );
          })}
          {me && <circle cx={me.x} cy={me.y} r={r} className="fill-text stroke-surface" strokeWidth={1.5 / Math.sqrt(v.k)}><title>You are here</title></circle>}
        </svg>
        {hovered && (
          <div className="pointer-events-none absolute top-2 left-2 rounded-lg border border-border bg-surface-raised px-2 py-1 text-sm shadow">
            {hovered.name}{countryStatus.get(hovered.id) ? ` · ${STATUS_LABEL[countryStatus.get(hovered.id)!]}` : ""}
          </div>
        )}
      </div>
      <p className="text-xs text-muted">Country shapes: Natural Earth (public domain). Your location is only used when you press Recenter, and is not saved.</p>
    </div>
  );
}
