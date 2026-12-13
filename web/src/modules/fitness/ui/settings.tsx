"use client";

import { useState } from "react";
import type { DietPeriod, FitnessProfile, HealthConnection, Targets } from "@/contract/fitness";
import { DASHBOARD_TILES } from "@/contract/fitness";
import { api } from "@/lib/api-client";
import { Alert, Button, Card, Dialog, Field, Input, Select } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, fmtDate, useAction, useLoad } from "@/modules/life/ui/kit";
import { useProfile } from "./shared";

const TILE_LABEL: Record<(typeof DASHBOARD_TILES)[number], string> = { workout: "Today's workout", steps: "Steps", weight: "Weight", bodyFat: "Body fat", restingHr: "Resting heart rate", calories: "Calories", macros: "Macros", water: "Water", weekly: "Weekly charts", sleep: "Sleep" };
const DATA_TYPES = [["workouts", "Workouts and routines"], ["nutrition", "Food, meals and water"], ["activity", "Activity and sleep"], ["body", "Body entries"], ["reports", "Health reports"]] as const;

export function FitnessSettingsView() {
  const { data, error } = useProfile();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  return <SettingsForm initial={data} />;
}

function SettingsForm({ initial }: { initial: FitnessProfile }) {
  const [p, setP] = useState<FitnessProfile>(initial);
  const act = useAction();
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<FitnessProfile>) => { setP({ ...p, ...patch }); setSaved(false); };
  const setT = (k: keyof Targets, v: string) => set({ targets: { ...p.targets, [k]: Number(v) || 0 } });
  const save = async () => { const r = await act.run(() => api<FitnessProfile>("/api/v1/fitness/profile", { method: "PATCH", body: p })); if (r) { setP(r); setSaved(true); } };

  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Fitness settings" actions={<Button onClick={save} disabled={act.busy}>Save</Button>} />
      <ErrorNote error={act.error} />
      {saved && <Alert tone="success">Saved.</Alert>}
      <Card title="You">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Units"><Select value={p.units} onChange={(e) => set({ units: e.target.value as FitnessProfile["units"] })}><option value="metric">Metric (kg, cm)</option><option value="imperial">Imperial (lb, in)</option></Select></Field>
          <Field label="Height (cm)"><Input type="number" min={40} max={260} value={p.heightCm ?? ""} onChange={(e) => set({ heightCm: e.target.value ? Number(e.target.value) : null })} /></Field>
          <Field label="Birth year"><Input type="number" min={1900} max={2100} value={p.birthYear ?? ""} onChange={(e) => set({ birthYear: e.target.value ? Number(e.target.value) : null })} /></Field>
          <Field label="Sex"><Select value={p.sex} onChange={(e) => set({ sex: e.target.value as FitnessProfile["sex"] })}><option value="unspecified">Prefer not to say</option><option value="female">Female</option><option value="male">Male</option></Select></Field>
        </div>
      </Card>
      <Card title="Goals">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Steps a day"><Input type="number" min={0} value={p.stepGoal} onChange={(e) => set({ stepGoal: Number(e.target.value) || 0 })} /></Field>
          <Field label="Exercise minutes"><Input type="number" min={0} value={p.exerciseMinGoal} onChange={(e) => set({ exerciseMinGoal: Number(e.target.value) || 0 })} /></Field>
          <Field label="Active energy (kcal)"><Input type="number" min={0} value={p.activeKcalGoal} onChange={(e) => set({ activeKcalGoal: Number(e.target.value) || 0 })} /></Field>
          <Field label="Sleep (hours)"><Input type="number" min={0} step="0.5" value={p.sleepGoalMin / 60} onChange={(e) => set({ sleepGoalMin: Math.round((Number(e.target.value) || 0) * 60) })} /></Field>
          <Field label="Target weight (kg)"><Input type="number" step="0.1" value={p.targetWeightKg ?? ""} onChange={(e) => set({ targetWeightKg: e.target.value ? Number(e.target.value) : null })} /></Field>
          <Field label="Target body fat (%)"><Input type="number" step="0.1" value={p.targetBodyFatPct ?? ""} onChange={(e) => set({ targetBodyFatPct: e.target.value ? Number(e.target.value) : null })} /></Field>
          <Field label="Rest timer (seconds)"><Input type="number" min={0} value={p.restTimerSec} onChange={(e) => set({ restTimerSec: Number(e.target.value) || 0 })} /></Field>
        </div>
      </Card>
      <Card title="Daily nutrition targets" description="Diet periods below can set different targets for a stretch of time.">
        <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
          {(["kcal", "protein", "carbs", "fat", "fiber", "waterMl"] as const).map((k) => (
            <Field key={k} label={{ kcal: "Calories", protein: "Protein (g)", carbs: "Carbs (g)", fat: "Fat (g)", fiber: "Fiber (g)", waterMl: "Water (ml)" }[k]}><Input type="number" min={0} value={p.targets[k]} onChange={(e) => setT(k, e.target.value)} /></Field>
          ))}
        </div>
      </Card>
      <DietPeriods defaults={p.targets} />
      <Card title="Overview tiles">
        <div className="flex flex-wrap gap-3">
          {DASHBOARD_TILES.map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={p.tiles.includes(t)} onChange={(e) => set({ tiles: e.target.checked ? [...p.tiles, t] : p.tiles.filter((x) => x !== t) })} />
              {TILE_LABEL[t]}
            </label>
          ))}
        </div>
      </Card>
      <Card title="Data sources" description="When phone health data and your own entries overlap on a day, your own entries win, then the first source here.">
        <ol className="flex flex-col gap-2">
          {p.sourcePriority.map((s, i) => (
            <li key={s} className="flex items-center justify-between rounded-lg border border-border p-2 text-sm">
              <span>{i + 1}. {s === "apple_health" ? "Apple Health" : s === "health_connect" ? "Health Connect" : s}</span>
              <Button variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => { const n = [...p.sourcePriority]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set({ sourcePriority: n }); }}>↑</Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-3 text-sm">
          {(["off", "usda"] as const).map((s) => (
            <label key={s} className="flex items-center gap-2">
              <input type="checkbox" checked={p.foodSources.includes(s)} onChange={(e) => set({ foodSources: e.target.checked ? [...p.foodSources, s] : p.foodSources.filter((x) => x !== s) })} />
              Search {s === "off" ? "Open Food Facts" : "USDA FoodData Central"}
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.workoutReminders} onChange={(e) => set({ workoutReminders: e.target.checked })} /> Workout reminders</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.reportReminders} onChange={(e) => set({ reportReminders: e.target.checked })} /> Reminders when a health report is due</label>
      </Card>
      <HealthDevices />
      <DataControls />
    </div>
  );
}

function DietPeriods({ defaults }: { defaults: Targets }) {
  const periods = useLoad<{ items: DietPeriod[] }>("/api/v1/fitness/diet-periods");
  const [form, setForm] = useState<{ name: string; startDate: string; endDate: string; targets: Targets } | null>(null);
  const act = useAction();
  return (
    <Card title="Diet periods">
      <ErrorNote error={act.error} />
      <ul className="flex flex-col gap-2 text-sm">
        {periods.data?.items.map((d) => (
          <li key={d.id} className="flex items-center justify-between rounded-lg border border-border p-2">
            <span>{d.name} · {fmtDate(d.startDate)} – {d.endDate ? fmtDate(d.endDate) : "ongoing"} · {d.targets.kcal} kcal</span>
            <Button variant="ghost" onClick={async () => { await act.run(() => api(`/api/v1/fitness/diet-periods/${d.id}`, { method: "DELETE" })); void periods.reload(); }}>Delete</Button>
          </li>
        ))}
      </ul>
      <div><Button variant="secondary" onClick={() => setForm({ name: "", startDate: new Date().toISOString().slice(0, 10), endDate: "", targets: defaults })}>Add a diet period</Button></div>
      <Dialog open={!!form} title="Diet period" error={act.error} onClose={() => { act.setError(null); setForm(null); }}>
        {form && (
          <form className="flex flex-col gap-3" onSubmit={async (e) => {
            e.preventDefault();
            if (await act.run(() => api("/api/v1/fitness/diet-periods", { method: "POST", body: { ...form, endDate: form.endDate || null } }))) { setForm(null); void periods.reload(); }
          }}>
            <Field label="Name"><Input required placeholder="Cut, bulk, maintenance…" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Starts"><Input type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
              <Field label="Ends"><Input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(["kcal", "protein", "carbs", "fat", "fiber", "waterMl"] as const).map((k) => (
                <Field key={k} label={k === "waterMl" ? "Water (ml)" : k}><Input type="number" min={0} value={form.targets[k]} onChange={(e) => setForm({ ...form, targets: { ...form.targets, [k]: Number(e.target.value) || 0 } })} /></Field>
              ))}
            </div>
            <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
          </form>
        )}
      </Dialog>
    </Card>
  );
}

function HealthDevices() {
  const conns = useLoad<{ connections: HealthConnection[] }>("/api/v1/fitness/health/connections");
  const [drop, setDrop] = useState<{ c: HealthConnection; purge: boolean } | null>(null);
  const act = useAction();
  return (
    <Card title="Phone health data" description="Steps, sleep, heart rate and weight are read from Apple Health or Health Connect by the Sarvix phone app. Nothing is written back.">
      <ErrorNote error={act.error} />
      {conns.data?.connections.length ? (
        <ul className="flex flex-col gap-2 text-sm">
          {conns.data.connections.map((c) => (
            <li key={c.deviceId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2">
              <span>{c.platform === "apple_health" ? "Apple Health" : "Health Connect"} · {c.connected ? `last synced ${c.lastSyncAt ? new Date(c.lastSyncAt).toLocaleString() : "never"}` : "disconnected"}<span className="block text-xs text-muted">{c.types.join(", ").replace(/_/g, " ")}</span></span>
              <span className="flex gap-1">
                {c.connected && <Button variant="ghost" onClick={() => setDrop({ c, purge: false })}>Disconnect</Button>}
                <Button variant="ghost" onClick={() => setDrop({ c, purge: true })}>Delete its data</Button>
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No phone connected yet. Open Fitness in the Sarvix app to connect.</p>}
      <Confirm
        open={!!drop}
        title={drop?.purge ? "Delete synced data" : "Disconnect"}
        action={drop?.purge ? "Delete" : "Disconnect"}
        text={drop?.purge ? "Stop syncing from this phone and delete every day, workout and body entry it sent? Your own entries stay." : "Stop syncing from this phone? What it already sent stays."}
        onClose={() => setDrop(null)}
        onConfirm={async () => { await act.run(() => api(`/api/v1/fitness/health/connections/${encodeURIComponent(drop!.c.deviceId)}${drop!.purge ? "?purge=1" : ""}`, { method: "DELETE" })); setDrop(null); void conns.reload(); }}
      />
    </Card>
  );
}

function DataControls() {
  const [types, setTypes] = useState<string[]>(DATA_TYPES.map(([t]) => t));
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);
  const act = useAction();
  return (
    <Card title="Your data" description="Download or delete Fitness data by type.">
      <ErrorNote error={act.error} />
      {done && <Alert tone="success">Deleted.</Alert>}
      <div className="flex flex-wrap gap-3 text-sm">
        {DATA_TYPES.map(([t, l]) => (
          <label key={t} className="flex items-center gap-2"><input type="checkbox" checked={types.includes(t)} onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.filter((x) => x !== t))} /> {l}</label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={`/api/v1/fitness/export?types=${types.join(",")}`} download><Button variant="secondary" disabled={!types.length}>Download JSON</Button></a>
        {(["workouts", "food-entries", "activity", "body"] as const).map((c) => <a key={c} href={`/api/v1/fitness/export?csv=${c}`} download><Button variant="ghost">{c.replace("-", " ")} CSV</Button></a>)}
        <Button variant="danger" disabled={!types.length} onClick={() => setConfirm(true)}>Delete selected</Button>
      </div>
      <Confirm open={confirm} title="Delete Fitness data" text="This permanently deletes every record of the selected types. It cannot be undone." onClose={() => setConfirm(false)} onConfirm={async () => { const ok = await act.run(() => api(`/api/v1/fitness/data?types=${types.join(",")}`, { method: "DELETE" })); setConfirm(false); if (ok) setDone(true); }} />
    </Card>
  );
}
