"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { Alert, Button, Chip, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import type { Recurrence } from "@/contract/common";
import { PRIORITIES, type Task, type TaskInput, TASK_VIEWS } from "@/contract/todo";
import { api, messageOf } from "@/lib/api-client";
import { Attachments } from "@/modules/files/ui/attachments";
import { type DisplayPrefs, formatClock, formatInstant, isoToLocalInput, localInputToIso, relativeDay } from "@/lib/format";
import { addDays } from "@/lib/time";

type View = (typeof TASK_VIEWS)[number];
type TaskList = { today: string; tasks: Task[]; counts: Record<View, number> };

const VIEW_LABEL: Record<View, string> = {
  myday: "My Day",
  inbox: "Inbox",
  today: "Today",
  upcoming: "Upcoming",
  overdue: "Overdue",
  all: "All open",
  completed: "Completed",
  deleted: "Recently deleted",
};

const PRIORITY_TONE: Record<string, string> = {
  urgent: "text-danger",
  high: "text-danger",
  medium: "text-warning",
  low: "text-primary",
  none: "text-muted",
};

export function TodoApp({ prefs, initialTaskId }: { prefs: DisplayPrefs; initialTaskId?: string }) {
  const router = useRouter();
  const [view, setView] = useState<View>("myday");
  const [data, setData] = useState<TaskList>();
  const [selectedId, setSelectedId] = useState<string | undefined>(initialTaskId);
  const [current, setSelected] = useState<Task>();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string>();

  const fetchList = useCallback(() => api<TaskList>(`/api/v1/tasks?view=${view}`), [view]);
  const load = useCallback(async () => {
    try {
      setData(await fetchList());
    } catch (e) {
      setError(messageOf(e));
    }
  }, [fetchList]);

  useEffect(() => {
    let live = true;
    fetchList().then(
      (d) => live && setData(d),
      (e) => live && setError(messageOf(e)),
    );
    return () => {
      live = false;
    };
  }, [fetchList]);

  useEffect(() => {
    if (!selectedId) return;
    api<Task>(`/api/v1/tasks/${selectedId}`).then(setSelected, (e) => setError(messageOf(e)));
  }, [selectedId]);
  const selected = selectedId && current?.id === selectedId ? current : undefined;

  const select = (id: string | undefined) => {
    setSelectedId(id);
    router.replace(id ? `/todo?task=${id}` : "/todo", { scroll: false });
  };

  const quickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !data) return;
    const defaults: TaskInput =
      view === "myday" ? { inMyDay: true } : view === "today" ? { dueDate: data.today } : view === "upcoming" ? { dueDate: addDays(data.today, 1) } : {};
    try {
      await api("/api/v1/tasks", { method: "POST", body: { title: title.trim(), ...defaults } });
      setTitle("");
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
  };

  const patch = async (id: string, body: TaskInput) => {
    try {
      const task = await api<Task>(`/api/v1/tasks/${id}`, { method: "PATCH", body });
      if (task.id === selectedId) setSelected(task);
      await load();
      return task;
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const act = async (path: string, method: string) => {
    try {
      await api(path, { method });
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">To-Do</h1>
      </header>
      {error && (
        <div onClick={() => setError(undefined)}>
          <Alert tone="error">{error}</Alert>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[11rem_minmax(0,1fr)] xl:grid-cols-[11rem_minmax(0,1fr)_20rem]">
        <nav aria-label="Lists" className="flex gap-1 overflow-x-auto lg:flex-col">
          {TASK_VIEWS.map((v) => (
            <button
              key={v}
              aria-current={view === v ? "page" : undefined}
              onClick={() => setView(v)}
              className="flex shrink-0 items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-surface-raised aria-[current=page]:bg-primary/10 aria-[current=page]:font-medium aria-[current=page]:text-primary"
            >
              {VIEW_LABEL[v]}
              {data && data.counts[v] > 0 && v !== "completed" && v !== "deleted" && (
                <span className={`text-xs ${v === "overdue" ? "text-danger" : "text-muted"}`}>{data.counts[v]}</span>
              )}
            </button>
          ))}
        </nav>

        <section aria-label={VIEW_LABEL[view]} className="flex min-w-0 flex-col gap-3">
          <div>
            <h2 className="text-lg font-semibold">{VIEW_LABEL[view]}</h2>
            {view === "myday" && data && <p className="text-sm text-muted">{relativeDay(data.today, prefs)} · tasks you chose to finish today</p>}
            {view === "deleted" && <p className="text-sm text-muted">Removed for good after 30 days.</p>}
          </div>
          {view !== "completed" && view !== "deleted" && (
            <form onSubmit={quickAdd} className="flex gap-2">
              <Input aria-label="New task" placeholder="Add a task" value={title} onChange={(e) => setTitle(e.target.value)} className="flex-1" maxLength={300} />
              <Button type="submit" disabled={!title.trim()}>
                <Icon name="plus" className="size-4" /> Add
              </Button>
            </form>
          )}
          {!data ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : data.tasks.length === 0 ? (
            <EmptyState>{view === "myday" ? "Nothing planned for today. Add a task, or pick some from your lists." : "No tasks here."}</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y divide-border card">
              {data.tasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  prefs={prefs}
                  selected={task.id === selectedId}
                  onToggle={() => patch(task.id, { completed: !task.completedAt })}
                  onOpen={() => select(task.id)}
                  onRestore={view === "deleted" ? () => act(`/api/v1/tasks/${task.id}/restore`, "POST") : undefined}
                />
              ))}
            </ul>
          )}
        </section>

        <aside aria-label="Task details" className="min-w-0 lg:col-span-2 xl:col-span-1">
          {selected ? (
            <TaskDetail
              key={selected.id}
              task={selected}
              prefs={prefs}
              onSave={(body) => patch(selected.id, body)}
              onClose={() => select(undefined)}
              onDelete={async () => {
                await act(`/api/v1/tasks/${selected.id}`, "DELETE");
                select(undefined);
              }}
              onDuplicate={() => act(`/api/v1/tasks/${selected.id}/duplicate`, "POST")}
              onAddSubtask={async (text) => {
                await api("/api/v1/tasks", { method: "POST", body: { title: text, parentId: selected.id } }).catch((e) => setError(messageOf(e)));
                setSelected(await api<Task>(`/api/v1/tasks/${selected.id}`));
                await load();
              }}
              onToggleSubtask={async (id, done) => {
                await patch(id, { completed: done });
                setSelected(await api<Task>(`/api/v1/tasks/${selected.id}`));
              }}
              onDeleteSubtask={async (id) => {
                await act(`/api/v1/tasks/${id}`, "DELETE");
                setSelected(await api<Task>(`/api/v1/tasks/${selected.id}`));
              }}
            />
          ) : (
            <p className="hidden rounded-2xl border border-dashed border-border-strong bg-surface/60 px-6 py-10 text-center text-sm text-muted xl:block">Select a task to see its details.</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function TaskRow({
  task,
  prefs,
  selected,
  onToggle,
  onOpen,
  onRestore,
}: {
  task: Task;
  prefs: DisplayPrefs;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onRestore?: () => void;
}) {
  const done = task.completedAt !== null;
  const doneSubtasks = task.subtasks.filter((s) => s.completedAt).length;
  return (
    <li className={`flex items-start gap-3 p-3 ${selected ? "bg-primary/5" : ""}`}>
      {onRestore ? (
        <Button variant="ghost" onClick={onRestore} className="min-h-0 px-2 py-1">
          <Icon name="restore" className="size-4" /> <span className="sr-only">Restore {task.title}</span>
        </Button>
      ) : (
        <input type="checkbox" checked={done} onChange={onToggle} aria-label={`Complete ${task.title}`} className="mt-1 size-5 shrink-0 accent-[var(--color-primary)]" />
      )}
      <button onClick={onOpen} className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left">
        <span className={`w-full truncate ${done ? "text-muted line-through" : ""}`}>{task.title}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          {task.priority !== "none" && <span className={`text-xs font-medium capitalize ${PRIORITY_TONE[task.priority]}`}>{task.priority}</span>}
          {task.dueDate && (
            <Chip tone={task.overdue ? "danger" : "default"}>
              {relativeDay(task.dueDate, prefs)}
              {task.dueTime ? ` ${formatClock(task.dueTime, prefs)}` : ""}
            </Chip>
          )}
          {task.inMyDay && <Chip tone="primary">My Day</Chip>}
          {task.recurrence && (
            <Chip>
              <Icon name="repeat" className="size-3" /> repeats
            </Chip>
          )}
          {task.remindAt && <Chip>🔔 {formatInstant(task.remindAt, prefs)}</Chip>}
          {task.subtasks.length > 0 && (
            <Chip>
              {doneSubtasks}/{task.subtasks.length}
            </Chip>
          )}
          {task.tags.map((t) => (
            <Chip key={t}>#{t}</Chip>
          ))}
        </span>
      </button>
    </li>
  );
}

const REPEATS: Array<{ label: string; value: Recurrence | null }> = [
  { label: "Does not repeat", value: null },
  { label: "Daily", value: { freq: "daily", interval: 1 } },
  { label: "Weekdays", value: { freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5] } },
  { label: "Weekly", value: { freq: "weekly", interval: 1 } },
  { label: "Monthly", value: { freq: "monthly", interval: 1 } },
  { label: "Yearly", value: { freq: "yearly", interval: 1 } },
];

const repeatIndex = (r: Recurrence | null) =>
  Math.max(
    0,
    REPEATS.findIndex((o) => (o.value === null ? r === null : r?.freq === o.value.freq && (r?.weekdays?.length ?? 0) === (o.value.weekdays?.length ?? 0))),
  );

function TaskDetail({
  task,
  prefs,
  onSave,
  onClose,
  onDelete,
  onDuplicate,
  onAddSubtask,
  onToggleSubtask,
  onDeleteSubtask,
}: {
  task: Task;
  prefs: DisplayPrefs;
  onSave: (body: TaskInput) => Promise<unknown>;
  onClose: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onAddSubtask: (title: string) => void;
  onToggleSubtask: (id: string, done: boolean) => void;
  onDeleteSubtask: (id: string) => void;
}) {
  const [subtask, setSubtask] = useState("");
  const deleted = task.deletedAt !== null;
  const save = (body: TaskInput) => void onSave(body);

  return (
    <div className="flex flex-col gap-4 card p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Task</h2>
        <button onClick={onClose} aria-label="Close details" className="rounded p-1 hover:bg-surface-raised">
          <Icon name="close" className="size-4" />
        </button>
      </div>
      <fieldset disabled={deleted} className="flex flex-col gap-3">
        <Field label="Title">
          <Input defaultValue={task.title} maxLength={300} onBlur={(e) => e.target.value.trim() && e.target.value !== task.title && save({ title: e.target.value.trim() })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={task.inMyDay} onChange={(e) => save({ inMyDay: e.target.checked })} className="size-4" />
          <Icon name="sun" className="size-4" /> In My Day
        </label>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Due">
            <Input type="date" defaultValue={task.dueDate ?? ""} onChange={(e) => save({ dueDate: e.target.value || null })} />
          </Field>
          <Field label="At">
            <Input type="time" disabled={!task.dueDate} defaultValue={task.dueTime ?? ""} onChange={(e) => save({ dueTime: e.target.value || null })} />
          </Field>
        </div>
        <Field label="Starts">
          <Input type="date" defaultValue={task.startDate ?? ""} onChange={(e) => save({ startDate: e.target.value || null })} />
        </Field>
        <Field label="Remind me">
          <Input
            type="datetime-local"
            defaultValue={isoToLocalInput(task.remindAt, prefs.timeZone)}
            onChange={(e) => save({ remindAt: localInputToIso(e.target.value, prefs.timeZone) })}
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Priority">
            <Select defaultValue={task.priority} onChange={(e) => save({ priority: e.target.value as Task["priority"] })}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p[0].toUpperCase() + p.slice(1)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Repeat" hint={task.recurrence && !task.dueDate ? "Needs a due date" : undefined}>
            <Select defaultValue={repeatIndex(task.recurrence)} onChange={(e) => save({ recurrence: REPEATS[Number(e.target.value)].value })}>
              {REPEATS.map((r, i) => (
                <option key={r.label} value={i} disabled={!!r.value && !task.dueDate}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Tags" hint="Comma separated">
          <Input defaultValue={task.tags.join(", ")} onBlur={(e) => save({ tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} />
        </Field>
        <Field label="Notes">
          <Textarea defaultValue={task.notes} onBlur={(e) => e.target.value !== task.notes && save({ notes: e.target.value })} />
        </Field>

        {!task.parentId && (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Subtasks</p>
            {task.subtasks.map((s) => (
              <div key={s.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!!s.completedAt} onChange={(e) => onToggleSubtask(s.id, e.target.checked)} aria-label={`Complete ${s.title}`} className="size-4" />
                <span className={`flex-1 ${s.completedAt ? "text-muted line-through" : ""}`}>{s.title}</span>
                <button onClick={() => onDeleteSubtask(s.id)} aria-label={`Delete ${s.title}`} className="text-muted">
                  ✕
                </button>
              </div>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (subtask.trim()) onAddSubtask(subtask.trim());
                setSubtask("");
              }}
              className="flex gap-2"
            >
              <Input aria-label="New subtask" placeholder="Add a step" value={subtask} onChange={(e) => setSubtask(e.target.value)} className="flex-1" />
              <Button type="submit" variant="secondary" disabled={!subtask.trim()}>
                Add
              </Button>
            </form>
          </div>
        )}
      </fieldset>
      {!deleted && !task.parentId && <Attachments module="task" recordId={task.id} />}
      {!deleted && (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onDuplicate}>
            <Icon name="copy" className="size-4" /> Duplicate
          </Button>
          <Button variant="danger" onClick={onDelete}>
            <Icon name="trash" className="size-4" /> Delete
          </Button>
        </div>
      )}
    </div>
  );
}
