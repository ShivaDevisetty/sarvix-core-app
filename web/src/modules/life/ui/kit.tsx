"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useState } from "react";
import { api, messageOf } from "@/lib/api-client";
import { Alert, Button, Dialog } from "@/components/ui";

/** Shared pieces for the Fitness, Travel and My Journey screens. */

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

/** Runs an action and keeps its error for display. Resolves to undefined only on failure (a 204 resolves to true). */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      return (r === undefined ? true : r) as T;
    } catch (e) {
      setError(messageOf(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

export const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const fmtDate = (date: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  date ? new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: "UTC" }) : "—";
export const fmtNum = (v: number | null | undefined, digits = 0) => (v == null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: digits }));
export function fmtMoney(minor: number | null | undefined, currency: string) {
  if (minor == null) return "—";
  try {
    const digits = new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(minor / 10 ** digits);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}
export function moneyDigits(currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}
/** "12.50" → 1250 minor units for the currency. */
/** Typed amount to minor units; null when blank, not a number or negative. */
export const toMinor = (text: string, currency: string) => {
  const clean = text.replace(/,/g, "").trim();
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10 ** moneyDigits(currency)) : null;
};
export const fromMinor = (minor: number | null | undefined, currency: string) => (minor == null ? "" : String(minor / 10 ** moneyDigits(currency)));

export function SubNav({ base, items }: { base: string; items: Array<{ href: string; label: string }> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Sections" className="flex gap-1 overflow-x-auto border-b border-border">
      {items.map((i) => {
        const href = `${base}${i.href}`;
        const active = i.href === "" ? pathname === base : pathname.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cx("shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors", active ? "border-primary text-primary" : "border-transparent text-muted hover:border-border-strong hover:text-text")}>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function PageHead({ title, actions, children }: { title: string; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      {children}
    </header>
  );
}

export function Stat({ label, value, sub, href }: { label: string; value: ReactNode; sub?: ReactNode; href?: string }) {
  const inner = (
    <>
      <span className="text-xs font-medium text-muted">{label}</span>
      <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </>
  );
  const cls = "flex flex-col gap-1 card p-4";
  return href ? <Link href={href} className={cx(cls, "hover:bg-surface-raised")}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

/** Horizontal progress toward a target; the text always states the numbers. */
export function Meter({ label, value, target, unit = "", over = "warn" }: { label: string; value: number; target: number | null; unit?: string; over?: "warn" | "good" }) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  const exceeded = target != null && value > target;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular-nums text-muted">
          {fmtNum(value, 1)}
          {target != null && ` / ${fmtNum(target, 1)}`}
          {unit && ` ${unit}`}
          {exceeded && over === "warn" && " · over"}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-raised" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={cx("h-full rounded-full", exceeded && over === "warn" ? "bg-danger" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  return error ? <Alert tone="error">{error}</Alert> : null;
}

export function Confirm({ open, title, text, action = "Delete", onConfirm, onClose }: { open: boolean; title: string; text: ReactNode; action?: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog open={open} title={title} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">{text}</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {action}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// --- Charts -------------------------------------------------------------------------
// One series per chart in the primary colour: the title names it, so no legend
// is needed. Thin 2px lines, recessive grid, a hover readout, and a table view.

type Point = { x: string; y: number | null };

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p / 2) * 2 * p;
}

export function TrendChart({ title, points, unit = "", kind = "line", target, format = (v: number) => fmtNum(v, 1), xLabel = (x: string) => fmtDate(x, { day: "numeric", month: "short" }) }: {
  title: string;
  points: Point[];
  unit?: string;
  kind?: "line" | "bar";
  target?: number | null;
  format?: (v: number) => string;
  xLabel?: (x: string) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const id = useId();
  const W = 640;
  const H = 200;
  const P = { l: 44, r: 12, t: 12, b: 26 };
  const values = points.map((p) => p.y).filter((v): v is number => v != null);
  const lo = kind === "bar" ? 0 : values.length ? Math.min(...values, target ?? Infinity) : 0;
  const hiRaw = values.length ? Math.max(...values, target ?? -Infinity) : 1;
  const min = kind === "bar" ? 0 : Math.floor(lo - (hiRaw - lo) * 0.1);
  const max = kind === "bar" ? niceMax(hiRaw) : Math.ceil(hiRaw + (hiRaw - lo) * 0.1 || hiRaw + 1);
  const n = Math.max(points.length, 1);
  const x = (i: number) => P.l + ((W - P.l - P.r) * (kind === "bar" ? i + 0.5 : i)) / (kind === "bar" ? n : Math.max(n - 1, 1));
  const y = (v: number) => P.t + (H - P.t - P.b) * (1 - (v - min) / (max - min || 1));
  const ticks = [min, (min + max) / 2, max];
  const path = useMemo(() => {
    let d = "";
    points.forEach((p, i) => {
      if (p.y == null) return;
      const prev = points[i - 1];
      d += `${d && prev?.y != null ? "L" : "M"}${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`;
    });
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, min, max]);
  const barW = Math.max(2, Math.min(28, (W - P.l - P.r) / n - 2));
  const h = hover != null ? points[hover] : null;

  return (
    <figure className="flex flex-col gap-2 card p-4" aria-labelledby={id}>
      <div className="flex items-start justify-between gap-2">
        <figcaption id={id} className="text-sm font-medium">
          {title}
        </figcaption>
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="tabular-nums" aria-live="polite">{h ? `${xLabel(h.x)}: ${h.y == null ? "no data" : `${format(h.y)}${unit ? ` ${unit}` : ""}`}` : ""}</span>
          {values.length > 0 && <button className="font-medium text-primary hover:underline" onClick={() => setTable((t) => !t)}>{table ? "Chart" : "Table"}</button>}
        </div>
      </div>
      {values.length === 0 ? (
        <p className="flex h-32 items-center justify-center rounded-xl bg-surface-raised text-sm text-muted">No data yet</p>
      ) : table ? (
        <div className="max-h-56 overflow-y-auto">
          <table className="w-full text-sm">
            <tbody>
              {points.map((p) => (
                <tr key={p.x} className="border-b border-border/60">
                  <td className="py-1">{xLabel(p.x)}</td>
                  <td className="py-1 text-right tabular-nums">{p.y == null ? "—" : `${format(p.y)}${unit ? ` ${unit}` : ""}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title} chart`} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth={1} />
              <text x={P.l - 6} y={y(t) + 4} textAnchor="end" className="fill-muted text-[11px]">{format(t)}</text>
            </g>
          ))}
          {target != null && <line x1={P.l} x2={W - P.r} y1={y(target)} y2={y(target)} className="stroke-muted" strokeDasharray="4 4" strokeWidth={1.5} />}
          {kind === "bar"
            ? points.map((p, i) =>
                p.y == null || p.y <= 0 ? null : (
                  <path key={p.x} className={cx("fill-primary", hover != null && hover !== i && "opacity-60")}
                    d={`M${x(i) - barW / 2} ${y(0)}V${y(p.y) + Math.min(4, y(0) - y(p.y))}q0 -4 4 -4h${barW - 8 > 0 ? barW - 8 : 0}q4 0 4 4V${y(0)}Z`} />
                ),
              )
            : <path d={path} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
          {kind === "line" && points.map((p, i) => (p.y != null && (points.length < 40 || hover === i) ? <circle key={p.x} cx={x(i)} cy={y(p.y)} r={hover === i ? 5 : 3} className="fill-primary stroke-surface" strokeWidth={2} /> : null))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} className="stroke-muted" strokeWidth={1} />}
          {[0, Math.floor((points.length - 1) / 2), points.length - 1].filter((v, i, a) => v >= 0 && a.indexOf(v) === i).map((i) => (
            <text key={i} x={x(i)} y={H - 8} textAnchor="middle" className="fill-muted text-[11px]">{points[i] ? xLabel(points[i].x) : ""}</text>
          ))}
          {points.map((p, i) => (
            <rect key={p.x} x={x(i) - (W - P.l - P.r) / n / 2} y={P.t} width={(W - P.l - P.r) / n} height={H - P.t - P.b} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} />
          ))}
        </svg>
      )}
    </figure>
  );
}

/** Ranked horizontal bars, one colour; each bar is labelled with its name and value. */
export function RankBars({ title, rows, format = (v: number) => fmtNum(v) }: { title: string; rows: Array<{ label: string; value: number; target?: number | null }>; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.value, r.target ?? 0)));
  return (
    <figure className="flex flex-col gap-3 card p-4">
      <figcaption className="text-sm font-medium">{title}</figcaption>
      {rows.length === 0 && <p className="text-sm text-muted">No data yet</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.label} className="flex flex-col gap-1" title={`${r.label}: ${format(r.value)}${r.target != null ? ` of ${format(r.target)}` : ""}`}>
            <div className="flex justify-between text-sm">
              <span className="capitalize">{r.label.replace(/_/g, " ")}</span>
              <span className="tabular-nums text-muted">
                {format(r.value)}
                {r.target != null && ` / ${format(r.target)}`}
              </span>
            </div>
            <div className="relative h-2 rounded-full bg-surface-raised">
              <div className={cx("h-full rounded-full", r.target != null && r.value > r.target ? "bg-danger" : "bg-primary")} style={{ width: `${(r.value / max) * 100}%` }} />
              {r.target != null && <div className="absolute -top-1 h-4 w-0.5 bg-text" style={{ left: `${(r.target / max) * 100}%` }} aria-hidden />}
            </div>
          </li>
        ))}
      </ul>
      {rows.some((r) => r.target != null) && <p className="text-xs text-muted">The bar is what was spent; the tick marks the plan.</p>}
    </figure>
  );
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-lg bg-surface-raised p-1">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)} className={cx("rounded-md px-3 py-1.5 text-sm font-medium transition-colors", value === o.value ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
