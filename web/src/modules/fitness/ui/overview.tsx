"use client";

import Link from "next/link";
import type { FitnessOverview } from "@/contract/fitness";
import { Button } from "@/components/ui";
import { ErrorNote, Meter, PageHead, Stat, TrendChart, fmtNum, useLoad } from "@/modules/life/ui/kit";
import { formatDuration, formatWeight } from "../logic";

export function FitnessOverviewView() {
  const { data, error } = useLoad<FitnessOverview>("/api/v1/fitness/overview");
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const { today, todayWorkout, week, profile } = data;
  const t = today.targets;
  const tiles = new Set(profile.tiles);
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Fitness" actions={<Link href="/fitness/nutrition"><Button variant="secondary">Log food</Button></Link>} />
      {tiles.has("workout") && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4">
          <div>
            <p className="text-xs text-muted">Today&apos;s workout</p>
            <p className="text-lg font-semibold">{todayWorkout ? todayWorkout.name : today.trainingDay ? "Planned" : "Rest day"}</p>
            {todayWorkout && <p className="text-sm text-muted capitalize">{todayWorkout.status.replace("_", " ")}</p>}
          </div>
          {todayWorkout && todayWorkout.status !== "completed" && (
            <Link href={`/fitness/workouts?session=${todayWorkout.id}`}>
              <Button>{todayWorkout.status === "planned" ? "Start" : "Continue"}</Button>
            </Link>
          )}
        </section>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.has("steps") && <Stat label="Steps" value={fmtNum(today.steps)} sub={`Goal ${fmtNum(profile.stepGoal)}`} href="/fitness/activity" />}
        {tiles.has("calories") && <Stat label="Calories" value={fmtNum(today.intake.kcal)} sub={`${fmtNum(Math.max(0, t.kcal - today.intake.kcal))} kcal left`} href="/fitness/nutrition" />}
        {tiles.has("weight") && <Stat label="Weight" value={formatWeight(today.weightKg, profile.units)} href="/fitness/body" />}
        {tiles.has("bodyFat") && <Stat label="Body fat" value={today.bodyFatPct == null ? "—" : `${fmtNum(today.bodyFatPct, 1)}%`} href="/fitness/body" />}
        {tiles.has("restingHr") && <Stat label="Resting heart rate" value={today.restingHr == null ? "—" : `${today.restingHr} bpm`} href="/fitness/activity" />}
        {tiles.has("sleep") && <Stat label="Sleep" value={formatDuration(today.sleepMin)} href="/fitness/activity" />}
        {tiles.has("water") && <Stat label="Water" value={`${fmtNum(today.waterMl)} ml`} sub={`Goal ${fmtNum(t.waterMl)} ml`} href="/fitness/nutrition" />}
      </div>
      {tiles.has("macros") && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
          <h2 className="text-sm font-medium">Today&apos;s nutrition</h2>
          <Meter label="Calories" value={today.intake.kcal} target={t.kcal} unit="kcal" />
          <Meter label="Protein" value={today.intake.protein} target={t.protein} unit="g" over="good" />
          <Meter label="Carbs" value={today.intake.carbs} target={t.carbs} unit="g" />
          <Meter label="Fat" value={today.intake.fat} target={t.fat} unit="g" />
          <Meter label="Fiber" value={today.intake.fiber} target={t.fiber} unit="g" over="good" />
        </section>
      )}
      {tiles.has("weekly") && (
        <div className="grid gap-3 md:grid-cols-2">
          <TrendChart title="Steps, last 7 days" kind="bar" points={week.map((d) => ({ x: d.date, y: d.steps }))} target={profile.stepGoal} format={(v) => fmtNum(v)} />
          <TrendChart title="Calories eaten, last 7 days" kind="bar" points={week.map((d) => ({ x: d.date, y: d.intake.kcal || null }))} target={t.kcal} unit="kcal" format={(v) => fmtNum(v)} />
        </div>
      )}
      {data.lastSync && <p className="text-xs text-muted">Health data last synced {new Date(data.lastSync).toLocaleString()}</p>}
    </div>
  );
}
