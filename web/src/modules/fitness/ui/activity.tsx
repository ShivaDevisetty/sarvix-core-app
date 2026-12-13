"use client";

import { useState } from "react";
import type { Activity, Insights } from "@/contract/fitness";
import { api } from "@/lib/api-client";
import { Button, Dialog, Field, Input } from "@/components/ui";
import { ErrorNote, PageHead, Stat, Tabs, TrendChart, fmtNum, shiftDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { formatDuration } from "../logic";
import { useProfile } from "./shared";

const RANGES = { "7": 7, "30": 30, "90": 90 } as const;

export function ActivityView() {
  const [range, setRange] = useState<keyof typeof RANGES>("30");
  const today = todayLocal();
  const from = shiftDate(today, -(RANGES[range] - 1));
  const data = useLoad<Insights>(`/api/v1/fitness/insights?from=${from}&to=${today}`);
  const profile = useProfile();
  const [adding, setAdding] = useState(false);
  const days = data.data?.days ?? [];
  const last = days[days.length - 1];
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Activity" actions={<Button variant="secondary" onClick={() => setAdding(true)}>Add a day by hand</Button>}>
        <Tabs value={range} onChange={setRange} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
      </PageHead>
      <ErrorNote error={data.error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Steps today" value={fmtNum(last?.steps)} sub={`Average ${fmtNum(data.data?.averages.steps)}`} />
        <Stat label="Active energy today" value={last?.activeKcal == null ? "—" : `${fmtNum(last.activeKcal)} kcal`} />
        <Stat label="Sleep last night" value={formatDuration(last?.sleepMin)} sub={`Average ${formatDuration(data.data?.averages.sleepMin)}`} />
        <Stat label="Resting heart rate" value={last?.restingHr == null ? "—" : `${last.restingHr} bpm`} sub={data.data?.averages.restingHr == null ? undefined : `Average ${fmtNum(data.data.averages.restingHr)} bpm`} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <TrendChart title="Steps" kind="bar" points={days.map((d) => ({ x: d.date, y: d.steps }))} target={profile.data?.stepGoal} format={(v) => fmtNum(v)} />
        <TrendChart title="Sleep (hours)" kind="bar" points={days.map((d) => ({ x: d.date, y: d.sleepMin == null ? null : d.sleepMin / 60 }))} target={profile.data ? profile.data.sleepGoalMin / 60 : null} unit="h" />
        <TrendChart title="Resting heart rate" points={days.map((d) => ({ x: d.date, y: d.restingHr }))} unit="bpm" format={(v) => fmtNum(v)} />
        <TrendChart title="Heart rate variability" points={days.map((d) => ({ x: d.date, y: d.hrv }))} unit="ms" format={(v) => fmtNum(v)} />
        <TrendChart title="Active energy" kind="bar" points={days.map((d) => ({ x: d.date, y: d.activeKcal }))} unit="kcal" target={profile.data?.activeKcalGoal} format={(v) => fmtNum(v)} />
        <TrendChart title="Exercise minutes" kind="bar" points={days.map((d) => ({ x: d.date, y: d.exerciseMin }))} unit="min" target={profile.data?.exerciseMinGoal} format={(v) => fmtNum(v)} />
      </div>
      <p className="text-xs text-muted">Phone health data (Apple Health or Health Connect) syncs from the Sarvix app. When several sources report the same day, entries you add by hand win, then your preferred source.</p>
      <Dialog open={adding} title="Add activity" onClose={() => setAdding(false)}>
        <ManualDay onDone={() => { setAdding(false); void data.reload(); }} />
      </Dialog>
    </div>
  );
}

function ManualDay({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState<Record<string, string>>({ date: todayLocal() });
  const act = useAction();
  const num = (k: string) => (f[k] ? Number(f[k]) : null);
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const body: Partial<Activity> = { date: f.date, steps: num("steps"), activeKcal: num("activeKcal"), exerciseMin: num("exerciseMin"), sleepMin: f.sleepH ? Math.round(Number(f.sleepH) * 60) : null, restingHr: num("restingHr") };
      if (await act.run(() => api("/api/v1/fitness/activity", { method: "POST", body }))) onDone();
    }}>
      <ErrorNote error={act.error} />
      <Field label="Date"><Input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        {[["steps", "Steps"], ["activeKcal", "Active energy (kcal)"], ["exerciseMin", "Exercise minutes"], ["sleepH", "Sleep (hours)"], ["restingHr", "Resting heart rate"]].map(([k, l]) => (
          <Field key={k} label={l}><Input type="number" min={0} step="any" value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
        ))}
      </div>
      <div className="flex justify-end"><Button disabled={act.busy}>Save</Button></div>
    </form>
  );
}
