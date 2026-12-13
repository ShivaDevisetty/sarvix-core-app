"use client";

import { useState } from "react";
import type { BodyEntry, FitnessProfile } from "@/contract/fitness";
import { api } from "@/lib/api-client";
import { Button, Dialog, EmptyState, Field, Input, Textarea } from "@/components/ui";
import { Attachments } from "@/modules/files/ui/attachments";
import { Confirm, ErrorNote, PageHead, Stat, TrendChart, fmtDate, fmtNum, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { bmi, bmiBand, kgToLb, lbToKg, weeklyAverages } from "../logic";
import { useProfile } from "./shared";

const MEASUREMENTS = ["waist", "chest", "hips", "arm", "thigh", "neck"];

export function BodyView() {
  const entries = useLoad<{ items: BodyEntry[] }>("/api/v1/fitness/body");
  const profile = useProfile();
  const [editing, setEditing] = useState<Partial<BodyEntry> | null>(null);
  const [del, setDel] = useState<BodyEntry | null>(null);
  const [compare, setCompare] = useState<[string, string] | null>(null);
  const act = useAction();
  const p = profile.data;
  const imperial = p?.units === "imperial";
  const list = [...(entries.data?.items ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const weights = list.filter((e) => e.weightKg != null);
  const latest = weights[weights.length - 1];
  const height = p?.heightCm ?? [...list].reverse().find((e) => e.heightCm)?.heightCm ?? null;
  const b = latest?.weightKg && height ? bmi(latest.weightKg, height) : null;
  const weekly = weeklyAverages(weights.map((e) => ({ date: e.date, value: e.weightKg! })));
  const show = (kg: number) => (imperial ? kgToLb(kg) : kg);

  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Body" actions={<Button onClick={() => setEditing({ date: todayLocal(), measurements: {} })}>Add entry</Button>} />
      <ErrorNote error={act.error ?? entries.error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Weight" value={latest ? `${fmtNum(show(latest.weightKg!), 1)} ${imperial ? "lb" : "kg"}` : "—"} sub={latest ? fmtDate(latest.date) : undefined} />
        <Stat label="Target" value={p?.targetWeightKg ? `${fmtNum(show(p.targetWeightKg), 1)} ${imperial ? "lb" : "kg"}` : "Not set"} sub={p?.targetWeightKg && latest ? `${fmtNum(Math.abs(show(latest.weightKg! - p.targetWeightKg)), 1)} to go` : undefined} />
        <Stat label="BMI" value={b ?? "—"} sub={b ? `${bmiBand(b)} range` : "Add your height in Settings"} />
        <Stat label="Body fat" value={[...list].reverse().find((e) => e.bodyFatPct)?.bodyFatPct != null ? `${fmtNum([...list].reverse().find((e) => e.bodyFatPct)!.bodyFatPct, 1)}%` : "—"} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <TrendChart title={`Weight (${imperial ? "lb" : "kg"})`} points={weights.map((e) => ({ x: e.date, y: show(e.weightKg!) }))} target={p?.targetWeightKg ? show(p.targetWeightKg) : null} unit={imperial ? "lb" : "kg"} />
        <TrendChart title="Weekly average weight" points={weekly.map((w) => ({ x: w.week, y: show(w.avg) }))} unit={imperial ? "lb" : "kg"} xLabel={(x) => `w/c ${fmtDate(x, { day: "numeric", month: "short" })}`} />
        <TrendChart title="Body fat (%)" points={list.filter((e) => e.bodyFatPct != null).map((e) => ({ x: e.date, y: e.bodyFatPct! }))} target={p?.targetBodyFatPct} unit="%" />
        <TrendChart title="Waist (cm)" points={list.filter((e) => e.measurements.waist != null).map((e) => ({ x: e.date, y: e.measurements.waist }))} unit="cm" />
      </div>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Entries</h2>
          {list.length >= 2 && <Button variant="secondary" onClick={() => setCompare([list[0].id, list[list.length - 1].id])}>Compare photos</Button>}
        </div>
        {list.length === 0 && <EmptyState>No body entries yet.</EmptyState>}
        <ul className="flex flex-col gap-2">
          {[...list].reverse().map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-3">
              <span>
                <span className="font-medium">{fmtDate(e.date)}</span>
                <span className="block text-xs text-muted">
                  {[e.weightKg != null && `${fmtNum(show(e.weightKg), 1)} ${imperial ? "lb" : "kg"}`, e.bodyFatPct != null && `${e.bodyFatPct}% fat`, ...Object.entries(e.measurements).map(([k, v]) => `${k} ${v} cm`)].filter(Boolean).join(" · ")}
                  {e.source !== "manual" && ` · from ${e.source.replace("_", " ")}`}
                </span>
              </span>
              <span className="flex gap-1">
                <Button variant="ghost" onClick={() => setEditing(e)}>Edit</Button>
                <Button variant="ghost" onClick={() => setDel(e)}>Delete</Button>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <Dialog open={!!editing} title={editing?.id ? "Edit entry" : "Add entry"} onClose={() => setEditing(null)}>
        {editing && <BodyForm entry={editing} profile={p} onDone={() => { setEditing(null); void entries.reload(); }} />}
      </Dialog>
      <Dialog open={!!compare} title="Compare progress photos" onClose={() => setCompare(null)}>
        {compare && (
          <div className="grid grid-cols-2 gap-3">
            {compare.map((id, i) => (
              <div key={i} className="flex flex-col gap-2">
                <select className="rounded-lg border border-border bg-surface p-2 text-sm" aria-label={i ? "Second entry" : "First entry"} value={id} onChange={(ev) => setCompare(i ? [compare[0], ev.target.value] : [ev.target.value, compare[1]])}>
                  {list.map((e) => <option key={e.id} value={e.id}>{fmtDate(e.date)}</option>)}
                </select>
                <Attachments module="body_entry" recordId={id} />
              </div>
            ))}
          </div>
        )}
      </Dialog>
      <Confirm open={!!del} title="Delete entry" text={`Delete the entry for ${fmtDate(del?.date)}?`} onClose={() => setDel(null)} onConfirm={async () => { await act.run(() => api(`/api/v1/fitness/body/${del!.id}`, { method: "DELETE" })); setDel(null); void entries.reload(); }} />
    </div>
  );
}

function BodyForm({ entry, profile, onDone }: { entry: Partial<BodyEntry>; profile: FitnessProfile | null; onDone: () => void }) {
  const imperial = profile?.units === "imperial";
  const [f, setF] = useState({
    date: entry.date ?? todayLocal(),
    weight: entry.weightKg != null ? String(imperial ? kgToLb(entry.weightKg) : entry.weightKg) : "",
    bodyFatPct: entry.bodyFatPct != null ? String(entry.bodyFatPct) : "",
    muscleKg: entry.muscleKg != null ? String(entry.muscleKg) : "",
    notes: entry.notes ?? "",
    measurements: Object.fromEntries(Object.entries(entry.measurements ?? {}).map(([k, v]) => [k, String(v)])) as Record<string, string>,
  });
  const act = useAction();
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const w = f.weight ? Number(f.weight) : null;
      const body = {
        date: f.date,
        weightKg: w == null ? null : imperial ? lbToKg(w) : w,
        bodyFatPct: f.bodyFatPct ? Number(f.bodyFatPct) : null,
        muscleKg: f.muscleKg ? Number(f.muscleKg) : null,
        notes: f.notes,
        measurements: Object.fromEntries(Object.entries(f.measurements).filter(([, v]) => v).map(([k, v]) => [k, Number(v)])),
      };
      if (await act.run(() => (entry.id ? api(`/api/v1/fitness/body/${entry.id}`, { method: "PATCH", body }) : api("/api/v1/fitness/body", { method: "POST", body })))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <Field label="Date"><Input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label={`Weight (${imperial ? "lb" : "kg"})`}><Input type="number" step="0.1" min={0} value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} /></Field>
        <Field label="Body fat (%)"><Input type="number" step="0.1" min={1} max={80} value={f.bodyFatPct} onChange={(e) => setF({ ...f, bodyFatPct: e.target.value })} /></Field>
        <Field label="Muscle (kg)"><Input type="number" step="0.1" min={0} value={f.muscleKg} onChange={(e) => setF({ ...f, muscleKg: e.target.value })} /></Field>
      </div>
      <p className="text-sm font-medium">Measurements (cm)</p>
      <div className="grid grid-cols-3 gap-2">
        {MEASUREMENTS.map((m) => (
          <Field key={m} label={m[0].toUpperCase() + m.slice(1)}><Input type="number" step="0.1" min={0} value={f.measurements[m] ?? ""} onChange={(e) => setF({ ...f, measurements: { ...f.measurements, [m]: e.target.value } })} /></Field>
        ))}
      </div>
      <Field label="Notes"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      {entry.id && <Attachments module="body_entry" recordId={entry.id} />}
      {!entry.id && <p className="text-xs text-muted">Save first, then add progress photos.</p>}
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}
