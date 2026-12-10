"use client";

import { useId, useState } from "react";
import { usePrivacy } from "./shared";

type Row = { label: string; a: number; b: number; aText: string; bText: string };

/**
 * Two measures side by side per period (income and spending), one axis,
 * a legend, hover values and a table view. Hidden in privacy mode.
 */
export function PairBars({ title, names, rows, axis }: { title: string; names: [string, string]; rows: Row[]; axis: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const { hidden } = usePrivacy();
  const id = useId();
  const W = 640;
  const H = 220;
  const P = { l: 56, r: 8, t: 12, b: 26 };
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const n = Math.max(rows.length, 1);
  const band = (W - P.l - P.r) / n;
  const bw = Math.max(2, Math.min(18, band / 2 - 4));
  const y = (v: number) => H - P.b - (v / top) * (H - P.t - P.b);
  const h = hover != null ? rows[hover] : null;

  return (
    <figure className="money-chart flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4" aria-labelledby={id}>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span id={id} className="font-semibold">{title}</span>
        <span className="flex items-center gap-3 text-muted">
          <Key color="var(--series-1)" name={names[0]} />
          <Key color="var(--series-2)" name={names[1]} />
          {!hidden && rows.length > 0 && <button className="underline" onClick={() => setTable((t) => !t)}>{table ? "Chart" : "Table"}</button>}
        </span>
      </figcaption>
      {hidden ? (
        <p className="text-sm text-muted">Hidden while privacy mode is on.</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">No data yet.</p>
      ) : table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="p-1">Period</th><th className="p-1 text-right">{names[0]}</th><th className="p-1 text-right">{names[1]}</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.label} className="border-t border-border tabular-nums"><td className="p-1">{r.label}</td><td className="p-1 text-right">{r.aText}</td><td className="p-1 text-right">{r.bText}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <>
          <p className="h-5 text-sm tabular-nums text-muted" aria-live="polite">{h ? `${h.label}: ${names[0]} ${h.aText} · ${names[1]} ${h.bText}` : ""}</p>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title} chart`} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth={1} />
                <text x={P.l - 6} y={y(t) + 4} textAnchor="end" className="fill-muted text-[11px]">{axis(t)}</text>
              </g>
            ))}
            {rows.map((r, i) => {
              const cx = P.l + band * i + band / 2;
              return (
                <g key={r.label} opacity={hover == null || hover === i ? 1 : 0.5}>
                  <Bar x={cx - bw - 1} w={bw} top={y(r.a)} base={y(0)} fill="var(--series-1)" />
                  <Bar x={cx + 1} w={bw} top={y(r.b)} base={y(0)} fill="var(--series-2)" />
                  {(n <= 12 || i % Math.ceil(n / 12) === 0) && <text x={cx} y={H - 8} textAnchor="middle" className="fill-muted text-[11px]">{r.label}</text>}
                  <rect x={P.l + band * i} y={P.t} width={band} height={H - P.t - P.b} fill="transparent" onMouseEnter={() => setHover(i)} />
                </g>
              );
            })}
          </svg>
        </>
      )}
    </figure>
  );
}

/** Bar with a 4px rounded top, square at the baseline. */
function Bar({ x, w, top, base, fill }: { x: number; w: number; top: number; base: number; fill: string }) {
  const h = base - top;
  if (h <= 0) return null;
  const r = Math.min(4, w / 2, h);
  return <path d={`M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`} style={{ fill }} />;
}

function Key({ color, name }: { color: string; name: string }) {
  return <span className="flex items-center gap-1"><span className="inline-block size-2.5 rounded-sm" style={{ background: color }} aria-hidden />{name}</span>;
}

function niceStep(max: number) {
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

/** Short axis label: 12k, 1.2M. */
export const compact = (v: number) => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(v);
