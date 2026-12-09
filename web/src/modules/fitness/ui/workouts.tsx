"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Routine, Workout } from "@/contract/fitness";
import { api } from "@/lib/api-client";
import { Button, Chip, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Attachments } from "@/modules/files/ui/attachments";
import { Confirm, ErrorNote, PageHead, fmtDate, shiftDate, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { estimated1rm, formatClock, setVolume } from "../logic";
import { useLibrary, useProfile } from "./shared";

export function WorkoutsView() {
  const params = useSearchParams();
  const router = useRouter();
  const sessionId = params.get("session");
  const today = todayLocal();
  const sessions = useLoad<{ items: Workout[] }>(`/api/v1/fitness/workouts?from=${shiftDate(today, -120)}&to=${shiftDate(today, 14)}`);
  const routines = useLoad<{ items: Routine[] }>("/api/v1/fitness/routines");
  const library = useLibrary();
  const act = useAction();
  const [routineId, setRoutineId] = useState("");

  const open = (id: string | null) => router.push(id ? `/fitness/workouts?session=${id}` : "/fitness/workouts");
  const start = async () => {
    const r = routines.data?.items.find((x) => x.id === routineId);
    const name = (id: string) => library.data?.exercises.find((e) => e.id === id)?.name ?? id;
    const body = {
      date: today,
      name: r?.name ?? "Workout",
      routineId: r?.id ?? null,
      status: "in_progress",
      startedAt: new Date().toISOString(),
      exercises: (r?.exercises ?? []).map((e) => ({ exerciseId: e.exerciseId, name: name(e.exerciseId), restSec: e.restSec, notes: e.notes, sets: e.sets.map((s) => ({ ...s, done: false })) })),
    };
    const w = await act.run(() => api<Workout>("/api/v1/fitness/workouts", { method: "POST", body }));
    if (w) {
      void sessions.reload();
      open(w.id);
    }
  };

  const current = sessions.data?.items.find((s) => s.id === sessionId);
  if (sessionId && current) return <ActiveWorkout key={current.id} initial={current} history={sessions.data!.items} onClose={() => { open(null); void sessions.reload(); }} />;

  const upcoming = sessions.data?.items.filter((s) => s.status === "planned" && s.date >= today).sort((a, b) => a.date.localeCompare(b.date)) ?? [];
  const past = sessions.data?.items.filter((s) => s.status !== "planned" || s.date < today).sort((a, b) => b.date.localeCompare(a.date)) ?? [];
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Workouts" />
      <ErrorNote error={act.error ?? sessions.error} />
      <section className="flex flex-wrap items-end gap-2 rounded-2xl border border-border bg-surface p-4">
        <Field label="Start a workout">
          <Select value={routineId} onChange={(e) => setRoutineId(e.target.value)}>
            <option value="">Empty workout</option>
            {routines.data?.items.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <Button onClick={start} disabled={act.busy}>Start now</Button>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Coming up</h2>
        {upcoming.length === 0 && <EmptyState>Nothing planned. Set up a weekly plan to see workouts here.</EmptyState>}
        <SessionList items={upcoming} onOpen={open} />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">History</h2>
        {past.length === 0 && <EmptyState>No workouts yet.</EmptyState>}
        <SessionList items={past} onOpen={open} />
      </section>
    </div>
  );
}

function SessionList({ items, onOpen }: { items: Workout[]; onOpen: (id: string) => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((s) => (
        <li key={s.id}>
          <button onClick={() => onOpen(s.id)} className="flex w-full items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-3 text-left hover:bg-surface-raised">
            <span>
              <span className="font-medium">{s.name}</span>
              <span className="block text-xs text-muted">{fmtDate(s.date, { weekday: "short", day: "numeric", month: "short" })} · {s.exercises.length} exercises{s.source !== "manual" && s.source !== "plan" ? ` · from ${s.source.replace("_", " ")}` : ""}</span>
            </span>
            <Chip tone={s.status === "completed" ? "primary" : s.status === "skipped" ? "danger" : "default"}>{s.status.replace("_", " ")}</Chip>
          </button>
        </li>
      ))}
    </ul>
  );
}

function elapsed(w: Workout, now: number) {
  if (!w.startedAt) return 0;
  const end = w.endedAt ? Date.parse(w.endedAt) : now;
  return Math.max(0, Math.round((end - Date.parse(w.startedAt)) / 1000) - w.pausedSec);
}

function ActiveWorkout({ initial, history, onClose }: { initial: Workout; history: Workout[]; onClose: () => void }) {
  const [w, setW] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [pausedAt, setPausedAt] = useState<number | null>(() => (initial.status === "paused" ? Date.now() : null));
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);
  const [skip, setSkip] = useState(false);
  const library = useLibrary();
  const profile = useProfile();
  const act = useAction();
  const [pick, setPick] = useState("");
  const live = w.status === "in_progress";

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const previous = useMemo(() => {
    const map = new Map<string, Workout["exercises"][number]["sets"]>();
    for (const s of [...history].filter((h) => h.status === "completed" && h.id !== w.id).sort((a, b) => b.date.localeCompare(a.date)))
      for (const e of s.exercises) if (!map.has(e.exerciseId)) map.set(e.exerciseId, e.sets);
    return map;
  }, [history, w.id]);

  const save = async (patch: Partial<Workout>) => {
    const next = { ...w, ...patch };
    setW(next);
    const body = Object.fromEntries(Object.keys(patch).map((k) => [k, next[k as keyof Workout]]));
    const saved = await act.run(() => api<Workout>(`/api/v1/fitness/workouts/${w.id}`, { method: "PATCH", body }));
    if (saved) setW(saved);
  };
  const setSet = (ei: number, si: number, patch: Record<string, unknown>) =>
    save({ exercises: w.exercises.map((e, i) => (i === ei ? { ...e, sets: e.sets.map((s, j) => (j === si ? { ...s, ...patch } : s)) } : e)) });

  const toggleDone = (ei: number, si: number) => {
    const done = !w.exercises[ei].sets[si].done;
    void setSet(ei, si, { done });
    const secs = w.exercises[ei].restSec || profile.data?.restTimerSec || 0;
    if (done && secs > 0) setRest({ until: Date.now() + secs * 1000, total: secs });
  };

  const begin = () => save({ status: "in_progress", startedAt: w.startedAt ?? new Date().toISOString() });
  const pause = () => { setPausedAt(Date.now()); void save({ status: "paused" }); };
  const resume = () => { const extra = pausedAt ? Math.round((Date.now() - pausedAt) / 1000) : 0; setPausedAt(null); void save({ status: "in_progress", pausedSec: w.pausedSec + extra }); };
  const finish = async () => { await save({ status: "completed", endedAt: new Date().toISOString() }); onClose(); };
  const volume = w.exercises.reduce((sum, e) => sum + e.sets.filter((s) => s.done).reduce((a, s) => a + setVolume(s), 0), 0);
  const shownSec = pausedAt ? elapsed({ ...w, endedAt: new Date(pausedAt).toISOString() }, now) : elapsed(w, now);

  return (
    <div className="flex flex-col gap-4">
      <PageHead title={w.name} actions={<Button variant="secondary" onClick={onClose}>Back</Button>}>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="tabular-nums text-2xl font-semibold" aria-label="Workout time">{formatClock(shownSec)}</span>
          <span className="text-muted">{fmtDate(w.date)} · volume {Math.round(volume).toLocaleString()} kg</span>
          {w.status === "planned" && <Button onClick={begin}>Start</Button>}
          {live && <Button variant="secondary" onClick={pause}>Pause</Button>}
          {w.status === "paused" && <Button onClick={resume}>Resume</Button>}
          {(live || w.status === "paused") && <Button onClick={finish}>Finish</Button>}
          {w.status === "planned" && <Button variant="ghost" onClick={() => setSkip(true)}>Skip</Button>}
          {w.status === "planned" && <Input type="date" aria-label="Move to date" value={w.date} onChange={(e) => e.target.value && save({ date: e.target.value })} className="w-auto" />}
        </div>
      </PageHead>
      <ErrorNote error={act.error} />
      {rest && rest.until > now && (
        <div role="timer" aria-live="polite" className="sticky top-2 z-10 flex items-center justify-between rounded-2xl bg-primary p-3 text-on-primary">
          <span>Rest {formatClock(Math.ceil((rest.until - now) / 1000))}</span>
          <div className="flex gap-2">
            <button className="underline" onClick={() => setRest({ ...rest, until: rest.until + 15_000 })}>+15 s</button>
            <button className="underline" onClick={() => setRest(null)}>Skip rest</button>
          </div>
        </div>
      )}
      {w.exercises.map((e, ei) => {
        const prev = previous.get(e.exerciseId);
        return (
          <section key={ei} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{e.name}</h2>
              <Button variant="ghost" aria-label={`Remove ${e.name}`} onClick={() => save({ exercises: w.exercises.filter((_, i) => i !== ei) })}>✕</Button>
            </div>
            <table className="w-full text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="text-left">Set</th><th className="text-left">Previous</th><th>kg</th><th>Reps</th><th>Done</th></tr>
              </thead>
              <tbody>
                {e.sets.map((s, si) => (
                  <tr key={si}>
                    <td className="py-1">{si + 1}</td>
                    <td className="py-1 text-muted">{prev?.[si] ? `${prev[si].weightKg ?? 0} × ${prev[si].reps ?? 0}` : "—"}</td>
                    <td className="py-1"><Input aria-label={`Set ${si + 1} weight`} type="number" step="0.5" min={0} className="w-20" value={s.weightKg ?? ""} onChange={(ev) => setSet(ei, si, { weightKg: ev.target.value ? Number(ev.target.value) : null })} /></td>
                    <td className="py-1"><Input aria-label={`Set ${si + 1} reps`} type="number" min={0} className="w-20" value={s.reps ?? ""} onChange={(ev) => setSet(ei, si, { reps: ev.target.value ? Number(ev.target.value) : null })} /></td>
                    <td className="py-1 text-center"><input type="checkbox" className="size-5" aria-label={`Set ${si + 1} done`} checked={s.done} onChange={() => toggleDone(ei, si)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between text-xs text-muted">
              <button className="underline" onClick={() => save({ exercises: w.exercises.map((x, i) => (i === ei ? { ...x, sets: [...x.sets, { ...(x.sets[x.sets.length - 1] ?? {}), done: false }] } : x)) })}>Add set</button>
              <span>Best estimated 1RM: {Math.max(0, ...e.sets.filter((s) => s.done && s.weightKg && s.reps).map((s) => estimated1rm(s.weightKg!, s.reps!))) || "—"} kg</span>
            </div>
          </section>
        );
      })}
      <div className="flex gap-2">
        <Select aria-label="Exercise to add" value={pick} onChange={(e) => setPick(e.target.value)} className="flex-1">
          <option value="">Add an exercise…</option>
          {library.data?.exercises.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
        <Button variant="secondary" disabled={!pick} onClick={() => { const x = library.data!.exercises.find((y) => y.id === pick)!; void save({ exercises: [...w.exercises, { exerciseId: x.id, name: x.name, restSec: profile.data?.restTimerSec ?? 90, notes: "", sets: [{ reps: 10, done: false }] }] }); setPick(""); }}>Add</Button>
      </div>
      <Field label="Notes"><Textarea defaultValue={w.notes} onBlur={(e) => e.target.value !== w.notes && save({ notes: e.target.value })} /></Field>
      <Attachments module="workout" recordId={w.id} />
      <Confirm open={skip} title="Skip workout" action="Skip" text="Mark this workout as skipped? It is removed from your Calendar." onClose={() => setSkip(false)} onConfirm={async () => { await save({ status: "skipped" }); onClose(); }} />
    </div>
  );
}
