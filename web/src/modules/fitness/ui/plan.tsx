"use client";

import { useMemo, useState } from "react";
import type { Exercise, Routine, WeeklyPlan } from "@/contract/fitness";
import { EQUIPMENT, MUSCLE_GROUPS } from "@/contract/fitness";
import { api } from "@/lib/api-client";
import { Button, Dialog, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Confirm, ErrorNote, PageHead, cx, useAction, useLoad } from "@/modules/life/ui/kit";
import { WEEKDAYS, useLibrary } from "./shared";

type Draft = { id?: string; name: string; notes: string; durationMin: number | null; reminderTime: string | null; exercises: Routine["exercises"] };

export function PlanView() {
  const plan = useLoad<WeeklyPlan>("/api/v1/fitness/plan");
  const routines = useLoad<{ items: Routine[] }>("/api/v1/fitness/routines");
  const library = useLibrary();
  const act = useAction();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [del, setDel] = useState<Routine | null>(null);
  const [tab, setTab] = useState<"week" | "library">("week");
  const byId = useMemo(() => new Map(routines.data?.items.map((r) => [r.id, r]) ?? []), [routines.data]);

  const days = WEEKDAYS.map((_, weekday) => plan.data?.days.find((d) => d.weekday === weekday) ?? { weekday, routineId: null, rest: true });
  const savePlan = (next: WeeklyPlan["days"]) =>
    act.run(async () => plan.setData(await api<WeeklyPlan>("/api/v1/fitness/plan", { method: "PUT", body: { days: next, repeat: plan.data?.repeat ?? true } })));
  const setDay = (weekday: number, routineId: string | null) => savePlan(days.map((d) => (d.weekday === weekday ? { weekday, routineId, rest: !routineId } : d)));
  const swap = (a: number, b: number) => {
    if (a === b) return;
    const next = days.map((d) => ({ ...d }));
    const ra = next[a];
    const rb = next[b];
    next[a] = { weekday: a, routineId: rb.routineId, rest: rb.rest };
    next[b] = { weekday: b, routineId: ra.routineId, rest: ra.rest };
    void savePlan(next);
  };

  const saveRoutine = async () => {
    if (!draft) return;
    const body = { name: draft.name, notes: draft.notes, durationMin: draft.durationMin, reminderTime: draft.reminderTime || null, exercises: draft.exercises };
    const ok = await act.run(() => (draft.id ? api(`/api/v1/fitness/routines/${draft.id}`, { method: "PATCH", body }) : api("/api/v1/fitness/routines", { method: "POST", body })));
    if (ok) {
      setDraft(null);
      void routines.reload();
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="Workout plan"
        actions={
          <>
            <Button variant={tab === "week" ? "primary" : "secondary"} onClick={() => setTab("week")}>Week</Button>
            <Button variant={tab === "library" ? "primary" : "secondary"} onClick={() => setTab("library")}>Exercises</Button>
          </>
        }
      />
      <ErrorNote error={act.error ?? plan.error ?? routines.error} />
      {tab === "week" ? (
        <>
          <section className="flex flex-col gap-2">
            <p className="text-sm text-muted">Pick a routine for each day. Drag a day onto another to swap them. Planned workouts appear in your Calendar.</p>
            <ul className="grid gap-2 md:grid-cols-7">
              {days.map((d) => (
                <li
                  key={d.weekday}
                  draggable
                  onDragStart={() => setDrag(d.weekday)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => drag != null && swap(drag, d.weekday)}
                  className={cx("flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3", drag === d.weekday && "opacity-60")}
                >
                  <span className="text-xs font-medium text-muted">{WEEKDAYS[d.weekday]}</span>
                  <Select aria-label={`${WEEKDAYS[d.weekday]} routine`} value={d.routineId ?? ""} onChange={(e) => setDay(d.weekday, e.target.value || null)}>
                    <option value="">Rest</option>
                    {routines.data?.items.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </Select>
                  {d.routineId && byId.get(d.routineId) && <span className="text-xs text-muted">{byId.get(d.routineId)!.exercises.length} exercises</span>}
                </li>
              ))}
            </ul>
          </section>
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Routines</h2>
              <Button onClick={() => setDraft({ name: "", notes: "", durationMin: null, reminderTime: null, exercises: [] })}>New routine</Button>
            </div>
            {routines.data?.items.length === 0 && <EmptyState>No routines yet. Make one, then put it on a day of the week.</EmptyState>}
            <ul className="grid gap-2 md:grid-cols-2">
              {routines.data?.items.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-2 rounded-2xl border border-border bg-surface p-4">
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-sm text-muted">{r.exercises.map((e) => library.data?.exercises.find((x) => x.id === e.exerciseId)?.name ?? e.exerciseId).join(", ") || "No exercises"}</p>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="ghost" onClick={() => setDraft({ id: r.id, name: r.name, notes: r.notes, durationMin: r.durationMin ?? null, reminderTime: r.reminderTime ?? null, exercises: r.exercises })}>Edit</Button>
                    <Button variant="ghost" onClick={() => setDel(r)}>Delete</Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : (
        <ExerciseLibrary exercises={library.data?.exercises ?? []} onChange={() => library.reload()} />
      )}

      <Dialog open={!!draft} title={draft?.id ? "Edit routine" : "New routine"} onClose={() => setDraft(null)}>
        {draft && <RoutineEditor draft={draft} setDraft={setDraft} exercises={library.data?.exercises ?? []} onSave={saveRoutine} busy={act.busy} />}
      </Dialog>
      <Confirm
        open={!!del}
        title="Delete routine"
        text={`Delete “${del?.name}”? Days that use it become rest days.`}
        onClose={() => setDel(null)}
        onConfirm={async () => {
          await act.run(() => api(`/api/v1/fitness/routines/${del!.id}`, { method: "DELETE" }));
          setDel(null);
          void routines.reload();
          void plan.reload();
        }}
      />
    </div>
  );
}

function RoutineEditor({ draft, setDraft, exercises, onSave, busy }: { draft: Draft; setDraft: (d: Draft) => void; exercises: Exercise[]; onSave: () => void; busy: boolean }) {
  const [pick, setPick] = useState("");
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const setEx = (i: number, patch: Partial<Draft["exercises"][number]>) => set({ exercises: draft.exercises.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <Field label="Name"><Input required value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Length (minutes)"><Input type="number" min={0} value={draft.durationMin ?? ""} onChange={(e) => set({ durationMin: e.target.value ? Number(e.target.value) : null })} /></Field>
        <Field label="Reminder time"><Input type="time" value={draft.reminderTime ?? ""} onChange={(e) => set({ reminderTime: e.target.value || null })} /></Field>
      </div>
      <ul className="flex flex-col gap-2">
        {draft.exercises.map((e, i) => (
          <li key={i} className="flex flex-col gap-2 rounded-xl border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="font-medium">{exercises.find((x) => x.id === e.exerciseId)?.name ?? e.exerciseId}</span>
              <div className="flex gap-1">
                <Button type="button" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => { const n = [...draft.exercises]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set({ exercises: n }); }}>↑</Button>
                <Button type="button" variant="ghost" aria-label="Remove" onClick={() => set({ exercises: draft.exercises.filter((_, j) => j !== i) })}>✕</Button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Sets"><Input type="number" min={1} max={30} value={e.sets.length} onChange={(ev) => { const n = Math.max(1, Math.min(30, Number(ev.target.value) || 1)); setEx(i, { sets: Array.from({ length: n }, (_, k) => e.sets[k] ?? e.sets[e.sets.length - 1] ?? { reps: 10 }) }); }} /></Field>
              <Field label="Reps"><Input type="number" min={0} value={e.sets[0]?.reps ?? ""} onChange={(ev) => setEx(i, { sets: e.sets.map((s) => ({ ...s, reps: ev.target.value ? Number(ev.target.value) : null })) })} /></Field>
              <Field label="Rest (s)"><Input type="number" min={0} value={e.restSec} onChange={(ev) => setEx(i, { restSec: Number(ev.target.value) || 0 })} /></Field>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Select aria-label="Exercise to add" value={pick} onChange={(e) => setPick(e.target.value)} className="flex-1">
          <option value="">Add an exercise…</option>
          {exercises.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
        <Button type="button" variant="secondary" disabled={!pick} onClick={() => { set({ exercises: [...draft.exercises, { exerciseId: pick, sets: [{ reps: 10 }, { reps: 10 }, { reps: 10 }], restSec: 90, notes: "" }] }); setPick(""); }}>Add</Button>
      </div>
      <Field label="Notes"><Textarea value={draft.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
      <div className="flex justify-end"><Button disabled={busy}>Save</Button></div>
    </form>
  );
}

function ExerciseLibrary({ exercises, onChange }: { exercises: Exercise[]; onChange: () => void }) {
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", type: "strength", muscles: ["chest"], equipment: "none", instructions: "" });
  const act = useAction();
  const shown = exercises.filter((e) => (!q || e.name.toLowerCase().includes(q.toLowerCase())) && (!muscle || e.muscles.includes(muscle as never)));
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Input placeholder="Search exercises" aria-label="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} className="flex-1" />
        <Select aria-label="Muscle group" value={muscle} onChange={(e) => setMuscle(e.target.value)}>
          <option value="">All muscles</option>
          {MUSCLE_GROUPS.map((m) => <option key={m} value={m}>{m.replace("_", " ")}</option>)}
        </Select>
        <Button onClick={() => setAdding(true)}>Add your own</Button>
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {shown.map((e) => (
          <li key={e.id} className="rounded-2xl border border-border bg-surface p-3">
            <p className="font-medium">{e.name} {e.custom && <span className="text-xs text-muted">(yours)</span>}</p>
            <p className="text-xs text-muted capitalize">{e.muscles.join(", ").replace(/_/g, " ")} · {e.equipment.replace("_", " ")}</p>
            {e.instructions && <p className="mt-1 text-sm">{e.instructions}</p>}
          </li>
        ))}
      </ul>
      <Dialog open={adding} title="Add an exercise" onClose={() => setAdding(false)}>
        <form className="flex flex-col gap-3" onSubmit={async (e) => {
          e.preventDefault();
          if (await act.run(() => api("/api/v1/fitness/exercises", { method: "POST", body: form }))) { setAdding(false); onChange(); }
        }}>
          <ErrorNote error={act.error} />
          <Field label="Name"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Type"><Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{["strength", "bodyweight", "cardio", "mobility", "sport"].map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Main muscle"><Select value={form.muscles[0]} onChange={(e) => setForm({ ...form, muscles: [e.target.value] })}>{MUSCLE_GROUPS.map((m) => <option key={m} value={m}>{m.replace("_", " ")}</option>)}</Select></Field>
          <Field label="Equipment"><Select value={form.equipment} onChange={(e) => setForm({ ...form, equipment: e.target.value })}>{EQUIPMENT.map((m) => <option key={m} value={m}>{m.replace("_", " ")}</option>)}</Select></Field>
          <Field label="How to do it"><Textarea value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} /></Field>
          <div className="flex justify-end"><Button disabled={act.busy}>Add</Button></div>
        </form>
      </Dialog>
    </section>
  );
}
