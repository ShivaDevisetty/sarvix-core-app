"use client";

import { useState } from "react";
import type { Insights } from "@/contract/fitness";
import { Field, Input } from "@/components/ui";
import { ErrorNote, PageHead, RankBars, Stat, Tabs, TrendChart, fmtDate, fmtNum, shiftDate, todayLocal, useLoad } from "@/modules/life/ui/kit";
import { formatDuration } from "../logic";

type Preset = "7" | "30" | "90" | "365" | "custom";

export function InsightsView() {
  const today = todayLocal();
  const [preset, setPreset] = useState<Preset>("30");
  const [custom, setCustom] = useState({ from: shiftDate(today, -29), to: today });
  const range = preset === "custom" ? custom : { from: shiftDate(today, -(Number(preset) - 1)), to: today };
  const { data, error } = useLoad<Insights>(`/api/v1/fitness/insights?from=${range.from}&to=${range.to}`);
  const w = data?.workouts;
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Insights">
        <div className="flex flex-wrap items-end gap-2">
          <Tabs value={preset} onChange={setPreset} options={[{ value: "7", label: "Week" }, { value: "30", label: "Month" }, { value: "90", label: "3 months" }, { value: "365", label: "Year" }, { value: "custom", label: "Custom" }]} />
          {preset === "custom" && (
            <>
              <Field label="From"><Input type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} /></Field>
              <Field label="To"><Input type="date" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} /></Field>
            </>
          )}
        </div>
      </PageHead>
      <ErrorNote error={error} />
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Workouts done" value={`${w!.completed} of ${w!.completed + w!.planned + w!.skipped}`} sub={w!.consistency == null ? undefined : `${Math.round(w!.consistency * 100)}% consistency`} />
            <Stat label="Training time" value={formatDuration(w!.minutes)} />
            <Stat label="Average calories" value={data.averages.kcal == null ? "—" : `${fmtNum(data.averages.kcal)} kcal`} sub={data.averages.protein == null ? undefined : `Protein ${fmtNum(data.averages.protein)} g`} />
            <Stat label="Energy balance" value={data.energyBalance == null ? "—" : `${data.energyBalance > 0 ? "+" : ""}${fmtNum(data.energyBalance)} kcal/day`} sub="Eaten minus burned" />
            <Stat label="Average steps" value={fmtNum(data.averages.steps)} />
            <Stat label="Average sleep" value={formatDuration(data.averages.sleepMin)} />
            <Stat label="Resting heart rate" value={data.averages.restingHr == null ? "—" : `${fmtNum(data.averages.restingHr)} bpm`} />
            <Stat label="Weight goal" value={data.goal.progress == null ? "—" : `${Math.round(data.goal.progress * 100)}%`} sub={data.goal.targetWeightKg ? `Target ${data.goal.targetWeightKg} kg` : "No target set"} />
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <TrendChart title="Calories eaten" kind="bar" points={data.days.map((d) => ({ x: d.date, y: d.intake.kcal || null }))} unit="kcal" format={(v) => fmtNum(v)} />
            <TrendChart title="Protein (g)" kind="bar" points={data.days.map((d) => ({ x: d.date, y: d.intake.protein || null }))} unit="g" format={(v) => fmtNum(v)} />
            <TrendChart title="Weekly average weight (kg)" points={data.weeklyWeight.map((x) => ({ x: x.week, y: x.avgKg }))} unit="kg" />
            <TrendChart title="Sleep (hours)" kind="bar" points={data.days.map((d) => ({ x: d.date, y: d.sleepMin == null ? null : d.sleepMin / 60 }))} unit="h" />
          </div>
          <RankBars title="Training volume by muscle (kg × reps)" rows={Object.entries(data.volumeByMuscle).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} />
          <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
            <h2 className="text-sm font-medium">Personal records</h2>
            {data.records.length === 0 ? <p className="text-sm text-muted">Finish workouts with weights to see records.</p> : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr><th>Exercise</th><th>Best set</th><th>Estimated 1RM</th><th>Date</th></tr></thead>
                <tbody>{data.records.map((r) => <tr key={r.exerciseId} className="border-t border-border"><td className="py-1">{r.name}</td><td>{r.weightKg} kg × {r.reps}</td><td>{r.estimated1rm} kg</td><td>{fmtDate(r.date)}</td></tr>)}</tbody>
              </table>
            )}
          </section>
          {data.dietPeriods.length > 0 && (
            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
              <h2 className="text-sm font-medium">Diet periods compared</h2>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr><th>Period</th><th>Days</th><th>Avg kcal</th><th>Avg protein</th><th>Weight change</th></tr></thead>
                <tbody>{data.dietPeriods.map((p) => <tr key={p.id} className="border-t border-border"><td className="py-1">{p.name}</td><td>{p.days}</td><td>{fmtNum(p.avgKcal)}</td><td>{fmtNum(p.avgProtein)} g</td><td>{p.weightChangeKg == null ? "—" : `${p.weightChangeKg > 0 ? "+" : ""}${p.weightChangeKg} kg`}</td></tr>)}</tbody>
              </table>
            </section>
          )}
        </>
      )}
    </div>
  );
}
