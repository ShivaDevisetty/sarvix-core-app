"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Chapter, Goal, JourneyPrefs, Landmark, Milestone, Review, Skill } from "@/contract/journey";
import { GOAL_CATEGORIES, LANDMARKS, MILESTONE_KINDS } from "@/contract/journey";
import { api } from "@/lib/api-client";
import { Button, Chip, Dialog, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { Attachments } from "@/modules/files/ui/attachments";
import { Confirm, ErrorNote, Meter, PageHead, Stat, Tabs, cx, fmtDate, newId, todayLocal, useAction, useLoad } from "@/modules/life/ui/kit";
import { goalProgress, landmarkOf, yearsBetween } from "../logic";
import { REALM } from "../realm.g";
import { Realm } from "./realm";

type Overview = { milestones: Milestone[]; goals: Goal[]; chapters: Chapter[]; counts: Record<string, number>; landmarks: Record<Landmark, number>; prefs: JourneyPrefs };
type Tab = "overview" | "timeline" | "goals" | "skills" | "reviews";
const label = (s: string) => (s[0].toUpperCase() + s.slice(1)).replace(/_/g, " ");
const LANDMARK_NAME = Object.fromEntries(REALM.landmarks.map((l) => [l.id, l.name])) as Record<Landmark, string>;
const GOAL_COLUMNS = ["dream", "planned", "in_progress", "done"] as const;

export function JourneyApp() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, error, reload, setData } = useLoad<Overview>("/api/v1/journey/overview");
  const [tab, setTab] = useState<Tab>("overview");
  const [landmark, setLandmark] = useState<Landmark | null>(null);
  const [editing, setEditing] = useState<Partial<Milestone> | null>(null);
  const [goal, setGoal] = useState<Partial<Goal> | null>(null);
  const [linkClosed, setLinkClosed] = useState(false);
  const act = useAction();

  const linkedId = params.get("milestone");
  const linked = linkedId && !linkClosed ? (data?.milestones.find((m) => m.id === linkedId) ?? null) : null;
  const shown = editing ?? linked;
  const closeMilestone = () => {
    setEditing(null);
    if (linkedId) {
      setLinkClosed(true);
      router.replace("/journey");
    }
  };

  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const setAppearance = async (appearance: JourneyPrefs["appearance"]) => {
    setData({ ...data, prefs: { appearance } });
    await act.run(() => api("/api/v1/journey/prefs", { method: "PATCH", body: { appearance } }));
  };
  const atLandmark = landmark ? data.milestones.filter((m) => landmarkOf(m) === landmark) : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="My Journey"
        actions={
          <>
            <Button variant="secondary" onClick={() => setGoal({ category: "personal", status: "dream", steps: [] })}>
              New goal
            </Button>
            <Button onClick={() => setEditing({ kind: "achievement", status: "past", startDate: todayLocal() })}>Add milestone</Button>
          </>
        }
      >
        <Tabs
          value={tab}
          onChange={setTab}
          options={[
            { value: "overview", label: "Overview" },
            { value: "timeline", label: "Timeline" },
            { value: "goals", label: "Goals" },
            { value: "skills", label: "Skills" },
            { value: "reviews", label: "Year in review" },
          ]}
        />
      </PageHead>
      <ErrorNote error={act.error} />

      {tab === "overview" && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Behind you" value={data.counts.past} sub="past milestones" />
            <Stat label="Now" value={data.counts.present} sub="ongoing" />
            <Stat label="Ahead" value={data.counts.future} sub="planned" />
            <Stat label="Goals done" value={`${data.counts.done} of ${data.counts.goals}`} />
          </div>
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">The Realm</h2>
              <Select aria-label="Realm appearance" value={data.prefs.appearance} onChange={(e) => setAppearance(e.target.value as JourneyPrefs["appearance"])} className="w-auto">
                <option value="auto">By time of day</option>
                <option value="dawn">Dawn</option>
                <option value="day">Day</option>
                <option value="twilight">Twilight</option>
              </Select>
            </div>
            <Realm counts={data.landmarks} appearance={data.prefs.appearance} selected={landmark} onSelect={(l) => setLandmark(l === landmark ? null : l)} />
            {landmark && (
              <section className="flex flex-col gap-2 card p-4">
                <h3 className="font-semibold">{LANDMARK_NAME[landmark]}</h3>
                <p className="text-sm text-muted">{REALM.landmarks.find((l) => l.id === landmark)?.text}</p>
                {atLandmark.length === 0 ? <p className="text-sm text-muted">Nothing here yet.</p> : <MilestoneList items={atLandmark} onOpen={setEditing} />}
              </section>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">Goals in progress</h2>
            {data.goals.filter((g) => g.status === "in_progress" || g.status === "planned").length === 0 && <EmptyState>No active goals.</EmptyState>}
            <ul className="grid gap-2 md:grid-cols-2">
              {data.goals
                .filter((g) => g.status === "in_progress" || g.status === "planned")
                .map((g) => (
                  <li key={g.id}>
                    <button onClick={() => setGoal(g)} className="flex w-full flex-col gap-2 card p-4 text-left hover:bg-surface-raised">
                      <span className="font-medium">{g.title}</span>
                      <Meter label={g.targetDate ? `By ${fmtDate(g.targetDate)}` : "Progress"} value={goalProgress(g)} target={100} unit="%" over="good" />
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        </>
      )}
      {tab === "timeline" && <Timeline data={data} onOpen={setEditing} reload={reload} />}
      {tab === "goals" && <GoalBoard goals={data.goals} onOpen={setGoal} />}
      {tab === "skills" && <Skills />}
      {tab === "reviews" && <Reviews milestones={data.milestones} />}

      <Dialog open={!!shown} title={shown?.id ? shown.title ?? "Milestone" : "Add milestone"} onClose={closeMilestone}>
        {shown && (
          <MilestoneForm
            key={shown.id ?? "new"}
            m={shown}
            chapters={data.chapters}
            onDone={() => {
              closeMilestone();
              void reload();
            }}
          />
        )}
      </Dialog>
      <Dialog open={!!goal} title={goal?.id ? "Goal" : "New goal"} onClose={() => setGoal(null)}>
        {goal && (
          <GoalForm
            key={goal.id ?? "new"}
            g={goal}
            onDone={() => {
              setGoal(null);
              void reload();
            }}
          />
        )}
      </Dialog>
      <p className="text-xs text-muted">
        My Journey is private to you. Nothing here is public or shared. <a className="font-medium text-primary hover:underline" href="/api/v1/journey/export" download>Download it as JSON</a>.
      </p>
    </div>
  );
}

function MilestoneList({ items, onOpen }: { items: Milestone[]; onOpen: (m: Milestone) => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((m) => (
        <li key={m.id}>
          <button onClick={() => onOpen(m)} className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-left hover:bg-surface-raised">
            <span>
              <span className="font-medium">{m.title}</span>
              {m.defining && <span className="text-muted"> ★</span>}
              <span className="block text-xs text-muted">
                {label(m.kind)}
                {m.organisation && ` · ${m.organisation}`}
                {m.startDate && ` · ${fmtDate(m.startDate, { month: "short", year: "numeric" })}`}
                {m.endDate && ` – ${fmtDate(m.endDate, { month: "short", year: "numeric" })}`}
                {m.startDate && (m.kind === "career" || m.kind === "education") && ` · ${yearsBetween(m.startDate, m.endDate ?? todayLocal())} years`}
              </span>
            </span>
            <Chip tone={m.status === "future" ? "primary" : "default"}>{m.status}</Chip>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Timeline({ data, onOpen, reload }: { data: Overview; onOpen: (m: Milestone) => void; reload: () => Promise<void> }) {
  const [kind, setKind] = useState("");
  const [place, setPlace] = useState<"" | Landmark>("");
  const [status, setStatus] = useState("");
  const [chapter, setChapter] = useState<Partial<Chapter> | null>(null);
  const [del, setDel] = useState<Chapter | null>(null);
  const act = useAction();
  const items = useMemo(
    () =>
      data.milestones
        .filter((m) => (!kind || m.kind === kind) && (!place || landmarkOf(m) === place) && (!status || m.status === status))
        .sort((a, b) => (b.startDate ?? "9999").localeCompare(a.startDate ?? "9999")),
    [data.milestones, kind, place, status],
  );
  const chapters = [...data.chapters].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const inChapter = (c: Chapter, m: Milestone) => m.chapterId === c.id || (!m.chapterId && !!m.startDate && m.startDate >= c.startDate && (!c.endDate || m.startDate <= c.endDate));
  const loose = items.filter((m) => !chapters.some((c) => inChapter(c, m)));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} className="w-auto">
          <option value="">All kinds</option>
          {MILESTONE_KINDS.map((k) => (
            <option key={k} value={k}>
              {label(k)}
            </option>
          ))}
        </Select>
        <Select aria-label="Landmark" value={place} onChange={(e) => setPlace(e.target.value as Landmark | "")} className="w-auto">
          <option value="">All landmarks</option>
          {LANDMARKS.map((l) => (
            <option key={l} value={l}>
              {LANDMARK_NAME[l]}
            </option>
          ))}
        </Select>
        <Select aria-label="When" value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
          <option value="">Past, present and future</option>
          <option value="past">Past</option>
          <option value="present">Present</option>
          <option value="future">Future</option>
        </Select>
        <Button variant="secondary" onClick={() => setChapter({ startDate: todayLocal(), color: "blue" })}>
          New chapter
        </Button>
      </div>
      <ErrorNote error={act.error} />
      {chapters.map((c) => {
        const list = items.filter((m) => inChapter(c, m));
        return (
          <section key={c.id} className="flex flex-col gap-2 rounded-2xl border-l-4 border-primary bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">
                {c.title}{" "}
                <span className="text-sm font-normal text-muted">
                  {fmtDate(c.startDate, { month: "short", year: "numeric" })} – {c.endDate ? fmtDate(c.endDate, { month: "short", year: "numeric" }) : "now"}
                </span>
              </h2>
              <span className="flex gap-1">
                <Button variant="ghost" onClick={() => setChapter(c)}>
                  Edit
                </Button>
                <Button variant="ghost" onClick={() => setDel(c)}>
                  Delete
                </Button>
              </span>
            </div>
            {c.description && <p className="text-sm text-muted">{c.description}</p>}
            {list.length ? <MilestoneList items={list} onOpen={onOpen} /> : <p className="text-sm text-muted">No milestones in this chapter.</p>}
          </section>
        );
      })}
      {loose.length > 0 && (
        <section className="flex flex-col gap-2">
          {chapters.length > 0 && <h2 className="font-semibold">Outside any chapter</h2>}
          <MilestoneList items={loose} onOpen={onOpen} />
        </section>
      )}
      {items.length === 0 && <EmptyState>No milestones match.</EmptyState>}
      <Dialog open={!!chapter} title={chapter?.id ? "Edit chapter" : "New chapter"} onClose={() => setChapter(null)}>
        {chapter && (
          <ChapterForm
            c={chapter}
            onDone={() => {
              setChapter(null);
              void reload();
            }}
          />
        )}
      </Dialog>
      <Confirm
        open={!!del}
        title="Delete chapter"
        text={`Delete the chapter “${del?.title}”? Its milestones stay.`}
        onClose={() => setDel(null)}
        onConfirm={async () => {
          await act.run(() => api(`/api/v1/journey/chapters/${del!.id}`, { method: "DELETE" }));
          setDel(null);
          void reload();
        }}
      />
    </div>
  );
}

function ChapterForm({ c, onDone }: { c: Partial<Chapter>; onDone: () => void }) {
  const [f, setF] = useState({ title: c.title ?? "", startDate: c.startDate ?? todayLocal(), endDate: c.endDate ?? "", description: c.description ?? "", color: c.color ?? "blue" });
  const act = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...f, endDate: f.endDate || null };
        if (await act.run(() => (c.id ? api(`/api/v1/journey/chapters/${c.id}`, { method: "PATCH", body }) : api("/api/v1/journey/chapters", { method: "POST", body })))) onDone();
      }}
    >
      <ErrorNote error={act.error} />
      <Field label="Title">
        <Input required placeholder="University years, Life in Berlin…" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="From">
          <Input type="date" required value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field>
        <Field label="Until">
          <Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </Field>
      </div>
      <Field label="About this chapter">
        <Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Field>
      <div className="flex justify-end">
        <Button disabled={act.busy}>Save</Button>
      </div>
    </form>
  );
}

function MilestoneForm({ m, chapters, onDone }: { m: Partial<Milestone>; chapters: Chapter[]; onDone: () => void }) {
  const [f, setF] = useState({
    kind: m.kind ?? "achievement",
    title: m.title ?? "",
    startDate: m.startDate ?? "",
    endDate: m.endDate ?? "",
    status: m.status ?? "past",
    location: m.location ?? "",
    organisation: m.organisation ?? "",
    role: m.role ?? "",
    description: m.description ?? "",
    chapterId: m.chapterId ?? "",
    defining: m.defining ?? false,
    expiryDate: m.expiryDate ?? "",
    remind: m.remind ?? false,
  });
  const [del, setDel] = useState(false);
  const act = useAction();
  const sourceHref = m.source ? ({ trip: `/travel/trips/${m.source.id}`, goal: "/journey", workout: `/fitness/workouts?session=${m.source.id}`, health_report: `/fitness/reports?report=${m.source.id}`, cashflow: "/cashflow" } as const)[m.source.type] : null;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...f, startDate: f.startDate || null, endDate: f.endDate || null, expiryDate: f.expiryDate || null, chapterId: f.chapterId || null };
        if (await act.run(() => (m.id ? api(`/api/v1/journey/milestones/${m.id}`, { method: "PATCH", body }) : api("/api/v1/journey/milestones", { method: "POST", body })))) onDone();
      }}
    >
      <ErrorNote error={act.error} />
      {sourceHref && (
        <p className="text-sm">
          From{" "}
          <Link className="font-medium text-primary hover:underline" href={sourceHref}>
            {m.source!.type.replace("_", " ")}
          </Link>
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Kind">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Milestone["kind"] })}>
            {MILESTONE_KINDS.map((k) => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="When">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Milestone["status"] })}>
            <option value="past">Past</option>
            <option value="present">Present (ongoing)</option>
            <option value="future">Future</option>
          </Select>
        </Field>
      </div>
      <Field label="Title">
        <Input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="From">
          <Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field>
        <Field label="Until">
          <Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </Field>
        <Field label="Organisation">
          <Input value={f.organisation} onChange={(e) => setF({ ...f, organisation: e.target.value })} />
        </Field>
        <Field label="Role">
          <Input value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} />
        </Field>
      </div>
      <Field label="Where">
        <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
      </Field>
      {f.kind === "certification" && (
        <div className="grid grid-cols-2 items-end gap-2">
          <Field label="Expires">
            <Input type="date" value={f.expiryDate} onChange={(e) => setF({ ...f, expiryDate: e.target.value })} />
          </Field>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={f.remind} onChange={(e) => setF({ ...f, remind: e.target.checked })} /> Remind me and add to Calendar
          </label>
        </div>
      )}
      {f.kind !== "certification" && f.status === "future" && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.remind} onChange={(e) => setF({ ...f, remind: e.target.checked })} /> Add to Calendar with reminders
        </label>
      )}
      {chapters.length > 0 && (
        <Field label="Chapter">
          <Select value={f.chapterId} onChange={(e) => setF({ ...f, chapterId: e.target.value })}>
            <option value="">By date</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Story">
        <Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={f.defining} onChange={(e) => setF({ ...f, defining: e.target.checked })} /> A defining moment
      </label>
      {m.id ? <Attachments module="milestone" recordId={m.id} /> : <p className="text-xs text-muted">Save first, then attach certificates, photos or documents.</p>}
      <div className="flex justify-between">
        {m.id ? (
          <Button type="button" variant="ghost" onClick={() => setDel(true)}>
            Delete
          </Button>
        ) : (
          <span />
        )}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm
        open={del}
        title="Delete milestone"
        text={`Delete “${m.title}”? Attached files stay in My Files.`}
        onClose={() => setDel(false)}
        onConfirm={async () => {
          if (await act.run(() => api(`/api/v1/journey/milestones/${m.id}`, { method: "DELETE" }))) onDone();
        }}
      />
    </form>
  );
}

function GoalBoard({ goals, onOpen }: { goals: Goal[]; onOpen: (g: Goal) => void }) {
  return (
    <div className="grid gap-3 md:grid-cols-4">
      {GOAL_COLUMNS.map((s) => {
        const list = goals.filter((g) => g.status === s);
        return (
          <section key={s} className="flex flex-col gap-2 rounded-2xl bg-surface-raised p-3">
            <h2 className="text-sm font-semibold">
              {label(s)} <span className="font-normal text-muted">{list.length}</span>
            </h2>
            {list.map((g) => (
              <button key={g.id} onClick={() => onOpen(g)} className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-3 text-left hover:bg-surface-raised">
                <span className="font-medium">{g.title}</span>
                <span className="text-xs text-muted">
                  {label(g.category)}
                  {g.targetDate && ` · by ${fmtDate(g.targetDate)}`} · {goalProgress(g)}%
                </span>
                {g.reschedules.length > 0 && <span className="text-xs text-muted">Moved {g.reschedules.length}×</span>}
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function GoalForm({ g, onDone }: { g: Partial<Goal>; onDone: () => void }) {
  const [f, setF] = useState({
    category: g.category ?? "personal",
    title: g.title ?? "",
    description: g.description ?? "",
    targetDate: g.targetDate ?? "",
    status: g.status ?? "dream",
    progress: g.progress != null ? String(g.progress) : "",
    steps: g.steps ?? [],
  });
  const [step, setStep] = useState("");
  const [del, setDel] = useState(false);
  const act = useAction();
  const body = () => ({ ...f, targetDate: f.targetDate || null, progress: f.progress === "" ? null : Number(f.progress) });
  const saveGoal = () => act.run(() => (g.id ? api<Goal>(`/api/v1/journey/goals/${g.id}`, { method: "PATCH", body: body() }) : api<Goal>("/api/v1/journey/goals", { method: "POST", body: body() })));
  const toTask = async (stepId: string) => {
    const r = await act.run(() => api<{ goal: Goal; taskId: string }>(`/api/v1/journey/goals/${g.id}/to-task`, { method: "POST", body: { stepId } }));
    if (r && typeof r === "object") setF({ ...f, steps: r.goal.steps });
  };
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await saveGoal()) onDone();
      }}
    >
      <ErrorNote error={act.error} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Area">
          <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Goal["category"] })}>
            {GOAL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {label(c)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Goal["status"] })}>
            {["dream", "planned", "in_progress", "done", "dropped"].map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Goal">
        <Input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Target date">
          <Input type="date" value={f.targetDate} onChange={(e) => setF({ ...f, targetDate: e.target.value })} />
        </Field>
        <Field label="Progress (%)" hint="Leave empty to follow the steps.">
          <Input type="number" min={0} max={100} value={f.progress} onChange={(e) => setF({ ...f, progress: e.target.value })} />
        </Field>
      </div>
      {g.reschedules && g.reschedules.length > 0 && (
        <p className="text-xs text-muted">
          Target moved: {g.reschedules.map((r) => `${fmtDate(r.from)} → ${fmtDate(r.to)}`).join(", ")}
        </p>
      )}
      <p className="text-sm font-medium">Steps</p>
      <ul className="flex flex-col gap-1">
        {f.steps.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-2 text-sm">
            <label className={cx("flex items-center gap-2", s.done && "text-muted line-through")}>
              <input type="checkbox" checked={s.done} onChange={() => setF({ ...f, steps: f.steps.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) })} />
              {s.text}
            </label>
            <span className="flex gap-2">
              {s.taskId ? (
                <Link className="font-medium text-primary hover:underline" href={`/todo?task=${s.taskId}`}>
                  Task
                </Link>
              ) : (
                g.id && (
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => toTask(s.id)}>
                    Make a task
                  </button>
                )
              )}
              <button type="button" aria-label={`Remove ${s.text}`} onClick={() => setF({ ...f, steps: f.steps.filter((x) => x.id !== s.id) })}>
                ✕
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input aria-label="New step" placeholder="Add a step" value={step} onChange={(e) => setStep(e.target.value)} className="flex-1" />
        <Button
          type="button"
          variant="secondary"
          disabled={!step}
          onClick={() => {
            setF({ ...f, steps: [...f.steps, { id: newId(), text: step, done: false }] });
            setStep("");
          }}
        >
          Add
        </Button>
      </div>
      {!g.id && <p className="text-xs text-muted">Save the goal to turn steps into To-Do tasks.</p>}
      <Field label="Why it matters">
        <Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Field>
      <p className="text-xs text-muted">Marking a goal done adds it to your timeline as a milestone.</p>
      <div className="flex justify-between">
        {g.id ? (
          <Button type="button" variant="ghost" onClick={() => setDel(true)}>
            Delete
          </Button>
        ) : (
          <span />
        )}
        <Button disabled={act.busy}>Save</Button>
      </div>
      <Confirm
        open={del}
        title="Delete goal"
        text={`Delete “${g.title}”? Tasks made from its steps stay in To-Do.`}
        onClose={() => setDel(false)}
        onConfirm={async () => {
          if (await act.run(() => api(`/api/v1/journey/goals/${g.id}`, { method: "DELETE" }))) onDone();
        }}
      />
    </form>
  );
}

function Skills() {
  const { data, reload, error } = useLoad<{ items: Skill[] }>("/api/v1/journey/skills");
  const [s, setS] = useState<Partial<Skill> | null>(null);
  const act = useAction();
  const list = [...(data?.items ?? [])].sort((a, b) => a.category.localeCompare(b.category) || b.level - a.level);
  return (
    <div className="flex flex-col gap-3">
      <ErrorNote error={error ?? act.error} />
      <div>
        <Button onClick={() => setS({ level: 3 })}>Add skill</Button>
      </div>
      {list.length === 0 && <EmptyState>No skills yet.</EmptyState>}
      <ul className="grid gap-2 md:grid-cols-2">
        {list.map((k) => (
          <li key={k.id}>
            <button onClick={() => setS(k)} className="flex w-full flex-col gap-1 card p-3 text-left hover:bg-surface-raised">
              <span className="flex justify-between">
                <span className="font-medium">{k.name}</span>
                <span aria-label={`Level ${k.level} of 5`} className="tabular-nums text-muted">
                  {"●".repeat(k.level)}
                  {"○".repeat(5 - k.level)}
                </span>
              </span>
              <span className="text-xs text-muted">
                {k.category || "General"}
                {k.lastUsed && ` · last used ${fmtDate(k.lastUsed, { month: "short", year: "numeric" })}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={!!s} title={s?.id ? "Edit skill" : "Add skill"} error={act.error} onClose={() => { act.setError(null); setS(null); }}>
        {s && (
          <form
            className="flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const body = { name: s.name, category: s.category ?? "", level: s.level ?? 3, since: s.since || null, lastUsed: s.lastUsed || null, notes: s.notes ?? "" };
              if (await act.run(() => (s.id ? api(`/api/v1/journey/skills/${s.id}`, { method: "PATCH", body }) : api("/api/v1/journey/skills", { method: "POST", body })))) {
                setS(null);
                void reload();
              }
            }}
          >
            <Field label="Skill">
              <Input required value={s.name ?? ""} onChange={(e) => setS({ ...s, name: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Area">
                <Input placeholder="Languages, design…" value={s.category ?? ""} onChange={(e) => setS({ ...s, category: e.target.value })} />
              </Field>
              <Field label="Level (1–5)">
                <Input type="number" min={1} max={5} value={s.level ?? 3} onChange={(e) => setS({ ...s, level: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })} />
              </Field>
              <Field label="Since">
                <Input type="date" value={s.since ?? ""} onChange={(e) => setS({ ...s, since: e.target.value })} />
              </Field>
              <Field label="Last used">
                <Input type="date" value={s.lastUsed ?? ""} onChange={(e) => setS({ ...s, lastUsed: e.target.value })} />
              </Field>
            </div>
            <Field label="Notes">
              <Textarea value={s.notes ?? ""} onChange={(e) => setS({ ...s, notes: e.target.value })} />
            </Field>
            <div className="flex justify-between">
              {s.id ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={async () => {
                    await act.run(() => api(`/api/v1/journey/skills/${s.id}`, { method: "DELETE" }));
                    setS(null);
                    void reload();
                  }}
                >
                  Delete
                </Button>
              ) : (
                <span />
              )}
              <Button disabled={act.busy}>Save</Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

const REVIEW_FIELDS = [
  ["summary", "The year in a few lines"],
  ["highlights", "Highlights"],
  ["lessons", "What I learned"],
  ["gratitude", "Grateful for"],
  ["nextYear", "For next year"],
] as const;

function Reviews({ milestones }: { milestones: Milestone[] }) {
  const { data, reload, error } = useLoad<{ items: Review[] }>("/api/v1/journey/reviews");
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const existing = data?.items.find((r) => r.year === year);
  return (
    <div className="flex flex-col gap-3">
      <ErrorNote error={error} />
      <div className="flex items-center gap-2">
        <Button variant="secondary" aria-label="Previous year" onClick={() => setYear(year - 1)}>
          ‹
        </Button>
        <span className="text-lg font-semibold tabular-nums">{year}</span>
        <Button variant="secondary" aria-label="Next year" disabled={year >= thisYear} onClick={() => setYear(year + 1)}>
          ›
        </Button>
      </div>
      {data && <ReviewForm key={`${year}:${existing?.updatedAt ?? "new"}`} year={year} review={existing} milestones={milestones.filter((m) => m.startDate?.startsWith(String(year)))} onSaved={() => void reload()} />}
    </div>
  );
}

function ReviewForm({ year, review, milestones, onSaved }: { year: number; review?: Review; milestones: Milestone[]; onSaved: () => void }) {
  const [f, setF] = useState<Record<string, string>>(Object.fromEntries(REVIEW_FIELDS.map(([k]) => [k, review?.[k] ?? ""])));
  const [defining, setDefining] = useState<string[]>(review?.definingIds ?? []);
  const [saved, setSaved] = useState(false);
  const act = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...f, definingIds: defining };
        if (await act.run(() => (review ? api(`/api/v1/journey/reviews/${review.id}`, { method: "PATCH", body }) : api("/api/v1/journey/reviews", { method: "POST", body: { ...body, year } })))) {
          setSaved(true);
          onSaved();
        }
      }}
    >
      <ErrorNote error={act.error} />
      {REVIEW_FIELDS.map(([k, l]) => (
        <Field key={k} label={l}>
          <Textarea value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        </Field>
      ))}
      {milestones.length > 0 && (
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="mb-1 font-medium">Defining moments of {year}</legend>
          {milestones.map((m) => (
            <label key={m.id} className="flex items-center gap-2">
              <input type="checkbox" checked={defining.includes(m.id)} onChange={(e) => setDefining(e.target.checked ? [...defining, m.id] : defining.filter((x) => x !== m.id))} />
              {m.title}
            </label>
          ))}
        </fieldset>
      )}
      <div className="flex items-center justify-end gap-3">
        {saved && <span className="text-sm text-muted">Saved</span>}
        <Button disabled={act.busy}>Save</Button>
      </div>
    </form>
  );
}
