"use client";
import { MODULE_NAMES } from "@/lib/managed-events";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { Alert, Button, Dialog, EmptyState, Field, Input, Select, Textarea } from "@/components/ui";
import { CALENDAR_COLORS, type CalendarSchema, type Event, type EventInput, type Occurrence } from "@/contract/calendar";
import type { Recurrence } from "@/contract/common";
import { api, messageOf } from "@/lib/api-client";
import { type DisplayPrefs, formatClock, formatDate, monthTitle, relativeDay, startOfWeek, weekdayName } from "@/lib/format";
import { addDays, daysBetween, todayIn, utcToZoned } from "@/lib/time";
import { GoogleSync } from "./google-sync";

type View = "month" | "week" | "day" | "agenda";

export const SWATCH: Record<string, string> = {
  blue: "bg-blue-500",
  green: "bg-green-500",
  red: "bg-red-500",
  orange: "bg-orange-500",
  purple: "bg-purple-500",
  teal: "bg-teal-500",
  pink: "bg-pink-500",
  gray: "bg-gray-500",
};
const SOFT: Record<string, string> = {
  blue: "bg-blue-500/15 border-blue-500",
  green: "bg-green-500/15 border-green-500",
  red: "bg-red-500/15 border-red-500",
  orange: "bg-orange-500/15 border-orange-500",
  purple: "bg-purple-500/15 border-purple-500",
  teal: "bg-teal-500/15 border-teal-500",
  pink: "bg-pink-500/15 border-pink-500",
  gray: "bg-gray-500/15 border-gray-500",
};

const HOUR_PX = 44;

function rangeFor(view: View, cursor: string, weekStart: number): { from: string; to: string } {
  if (view === "day") return { from: cursor, to: addDays(cursor, 1) };
  if (view === "week") {
    const from = startOfWeek(cursor, weekStart);
    return { from, to: addDays(from, 7) };
  }
  if (view === "agenda") return { from: cursor, to: addDays(cursor, 60) };
  const first = `${cursor.slice(0, 7)}-01`;
  const from = startOfWeek(first, weekStart);
  return { from, to: addDays(from, 42) };
}

function step(view: View, cursor: string, dir: 1 | -1): string {
  if (view === "day") return addDays(cursor, dir);
  if (view === "week") return addDays(cursor, 7 * dir);
  if (view === "agenda") return addDays(cursor, 30 * dir);
  const [y, m] = cursor.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + dir, 1));
  return d.toISOString().slice(0, 10);
}

export function CalendarApp({ prefs, initialDate, initialEventId }: { prefs: DisplayPrefs; initialDate?: string; initialEventId?: string }) {
  const router = useRouter();
  const today = todayIn(prefs.timeZone);
  const [view, setView] = useState<View>(initialDate ? "day" : "month");
  const [cursor, setCursor] = useState(initialDate ?? today);
  const [calendars, setCalendars] = useState<CalendarSchema[]>([]);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [editing, setEditing] = useState<{ event?: Event; date?: string; time?: string } | null>(null);
  const [error, setError] = useState<string>();
  const range = useMemo(() => rangeFor(view, cursor, prefs.weekStart), [view, cursor, prefs.weekStart]);

  const fetchAll = useCallback(
    () =>
      Promise.all([
        api<{ calendars: CalendarSchema[] }>("/api/v1/calendars"),
        api<{ occurrences: Occurrence[] }>(`/api/v1/events?from=${range.from}&to=${range.to}`),
      ]),
    [range],
  );
  const apply = useCallback(([cals, occ]: [{ calendars: CalendarSchema[] }, { occurrences: Occurrence[] }]) => {
    setCalendars(cals.calendars);
    setOccurrences(occ.occurrences);
  }, []);
  const load = useCallback(async () => {
    try {
      apply(await fetchAll());
    } catch (e) {
      setError(messageOf(e));
    }
  }, [fetchAll, apply]);

  useEffect(() => {
    let live = true;
    fetchAll().then(
      (r) => live && apply(r),
      (e) => live && setError(messageOf(e)),
    );
    return () => {
      live = false;
    };
  }, [fetchAll, apply]);

  const openEvent = useCallback(async (id: string) => {
    try {
      setEditing({ event: await api<Event>(`/api/v1/events/${id}`) });
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    if (!initialEventId) return;
    api<Event>(`/api/v1/events/${initialEventId}`).then(
      (event) => setEditing({ event }),
      (e) => setError(messageOf(e)),
    );
  }, [initialEventId]);

  const goTo = (date: string, v: View = "day") => {
    setCursor(date);
    setView(v);
    router.replace(`/calendar?date=${date}`, { scroll: false });
  };

  const byDate = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const o of occurrences) {
      for (let d = o.startDate; d <= o.endDate && d < range.to; d = addDays(d, 1)) {
        if (d < range.from) continue;
        map.set(d, [...(map.get(d) ?? []), o]);
      }
    }
    return map;
  }, [occurrences, range]);

  const title =
    view === "month"
      ? monthTitle(cursor, prefs.locale)
      : view === "day"
        ? `${weekdayName(cursor, prefs.locale)}, ${formatDate(cursor, prefs)}`
        : `${formatDate(range.from, prefs)} – ${formatDate(addDays(range.to, -1), prefs)}`;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">Calendar</h1>
        <Button onClick={() => setEditing({ date: view === "month" ? today : cursor })}>
          <Icon name="plus" className="size-4" /> New event
        </Button>
      </header>
      {error && (
        <div onClick={() => setError(undefined)}>
          <Alert tone="error">{error}</Alert>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => goTo(today, view)}>
          Today
        </Button>
        <Button variant="ghost" aria-label="Previous" onClick={() => setCursor(step(view, cursor, -1))}>
          <Icon name="chevronLeft" className="size-4" />
        </Button>
        <Button variant="ghost" aria-label="Next" onClick={() => setCursor(step(view, cursor, 1))}>
          <Icon name="chevronRight" className="size-4" />
        </Button>
        <h2 className="mr-auto text-lg font-medium" aria-live="polite">
          {title}
        </h2>
        <div role="tablist" aria-label="View" className="flex rounded-lg border border-border p-1 text-sm">
          {(["month", "week", "day", "agenda"] as const).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className="rounded-md px-3 py-1 capitalize aria-selected:bg-primary/10 aria-selected:text-primary">
              {v}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="min-w-0">
          {view === "month" && <MonthGrid range={range} cursor={cursor} today={today} byDate={byDate} prefs={prefs} onDay={(d) => goTo(d)} onEvent={openEvent} />}
          {(view === "week" || view === "day") && (
            <TimeGrid
              days={Array.from({ length: daysBetween(range.from, range.to) }, (_, i) => addDays(range.from, i))}
              today={today}
              byDate={byDate}
              prefs={prefs}
              onEvent={openEvent}
              onSlot={(date, time) => setEditing({ date, time })}
            />
          )}
          {view === "agenda" && <Agenda byDate={byDate} range={range} prefs={prefs} onEvent={openEvent} />}
        </div>
        <div className="flex flex-col gap-3">
          <CalendarList calendars={calendars} onChanged={load} onError={setError} />
          <GoogleSync onChanged={load} />
        </div>
      </div>

      {editing?.event?.managedBy && <ManagedEventDialog event={editing.event} prefs={prefs} onClose={() => setEditing(null)} />}
      {editing && !editing.event?.managedBy && (
        <EventDialog
          key={editing.event?.id ?? `${editing.date}${editing.time}`}
          initial={editing}
          calendars={calendars}
          prefs={prefs}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

/** Events kept up to date by another module; the Calendar only shows them. */
function ManagedEventDialog({ event, prefs, onClose }: { event: Event; prefs: DisplayPrefs; onClose: () => void }) {
  const mod = MODULE_NAMES[event.managedBy ?? "vault"];
  return (
    <Dialog open title={event.title} onClose={onClose}>
      <div className="space-y-4">
        <p>
          {formatDate(event.startDate, prefs)}
          {event.endDate !== event.startDate && <> – {formatDate(event.endDate, prefs)}</>}
        </p>
        <p className="text-sm text-muted">
          This event is kept up to date by {mod.owner}. Change the date or reminders there{mod.locked ? "; it opens after you unlock it" : ""}.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <a className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-on-primary hover:opacity-90" href={mod.href}>
            Open {mod.open}
          </a>
        </div>
      </div>
    </Dialog>
  );
}

function EventChip({ o, prefs, onEvent }: { o: Occurrence; prefs: DisplayPrefs; onEvent: (id: string) => void }) {
  const time = o.allDay ? "" : `${formatClock(utcToZoned(new Date(o.startsAt), prefs.timeZone).time, prefs)} `;
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onEvent(o.eventId);
      }}
      className={`flex w-full items-center gap-1 truncate rounded px-1 text-left text-[11px] leading-5 ${o.allDay ? `${SWATCH[o.color]} text-white` : "hover:bg-surface-raised"}`}
    >
      {!o.allDay && <span className={`size-1.5 shrink-0 rounded-full ${SWATCH[o.color]}`} />}
      <span className="truncate">
        {time && <span className="hidden xl:inline">{time}</span>}
        {o.title}
      </span>
    </button>
  );
}

function MonthGrid({
  range,
  cursor,
  today,
  byDate,
  prefs,
  onDay,
  onEvent,
}: {
  range: { from: string };
  cursor: string;
  today: string;
  byDate: Map<string, Occurrence[]>;
  prefs: DisplayPrefs;
  onDay: (d: string) => void;
  onEvent: (id: string) => void;
}) {
  const days = Array.from({ length: 42 }, (_, i) => addDays(range.from, i));
  const month = cursor.slice(0, 7);
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="grid grid-cols-7 border-b border-border text-center text-xs text-muted">
        {days.slice(0, 7).map((d) => (
          <div key={d} className="py-2">
            {weekdayName(d, prefs.locale, "short")}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const items = byDate.get(d) ?? [];
          return (
            <div
              key={d}
              role="button"
              tabIndex={0}
              aria-label={`${formatDate(d, prefs)}, ${items.length} events`}
              onClick={() => onDay(d)}
              onKeyDown={(e) => e.key === "Enter" && onDay(d)}
              className={`flex min-h-24 cursor-pointer flex-col gap-0.5 border-b border-r border-border p-1 hover:bg-surface-raised/50 ${d.slice(0, 7) !== month ? "opacity-50" : ""}`}
            >
              <span className={`self-end rounded-full px-1.5 text-xs ${d === today ? "bg-primary font-semibold text-on-primary" : ""}`}>{Number(d.slice(8))}</span>
              {items.slice(0, 3).map((o) => (
                <EventChip key={o.key} o={o} prefs={prefs} onEvent={onEvent} />
              ))}
              {items.length > 3 && <span className="px-1 text-[11px] text-muted">+{items.length - 3} more</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function minutesOfDay(iso: string, date: string, timeZone: string, edge: "start" | "end") {
  const local = utcToZoned(new Date(iso), timeZone);
  if (local.date < date) return 0;
  if (local.date > date) return edge === "end" ? 1440 : 0;
  const [h, m] = local.time.split(":").map(Number);
  return h * 60 + m;
}

function TimeGrid({
  days,
  today,
  byDate,
  prefs,
  onEvent,
  onSlot,
}: {
  days: string[];
  today: string;
  byDate: Map<string, Occurrence[]>;
  prefs: DisplayPrefs;
  onEvent: (id: string) => void;
  onSlot: (date: string, time: string) => void;
}) {
  const cols = `3rem repeat(${days.length}, minmax(0, 1fr))`;
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="grid border-b border-border" style={{ gridTemplateColumns: cols }}>
        <div />
        {days.map((d) => (
          <div key={d} className="flex flex-col gap-0.5 border-l border-border p-1 text-center text-xs">
            <span className={d === today ? "font-semibold text-primary" : "text-muted"}>
              {weekdayName(d, prefs.locale, "short")} {Number(d.slice(8))}
            </span>
            {(byDate.get(d) ?? [])
              .filter((o) => o.allDay)
              .map((o) => (
                <EventChip key={o.key} o={o} prefs={prefs} onEvent={onEvent} />
              ))}
          </div>
        ))}
      </div>
      <div
        className="max-h-[36rem] overflow-y-auto"
        ref={(el) => {
          // Open at 7:00 rather than midnight; only on first attach.
          if (el && !el.dataset.scrolled) {
            el.scrollTop = 7 * HOUR_PX;
            el.dataset.scrolled = "1";
          }
        }}
      >
        <div className="relative grid" style={{ gridTemplateColumns: cols, height: HOUR_PX * 24 }}>
          <div>
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="pr-1 text-right text-[10px] text-muted" style={{ height: HOUR_PX }}>
                {h === 0 ? "" : formatClock(`${String(h).padStart(2, "0")}:00`, prefs)}
              </div>
            ))}
          </div>
          {days.map((d) => {
            const timed = (byDate.get(d) ?? []).filter((o) => !o.allDay);
            const lanes: number[] = [];
            const placed = timed.map((o) => {
              const start = minutesOfDay(o.startsAt, d, prefs.timeZone, "start");
              const end = Math.max(start + 20, minutesOfDay(o.endsAt, d, prefs.timeZone, "end"));
              let lane = lanes.findIndex((last) => last <= start);
              if (lane < 0) lane = lanes.length;
              lanes[lane] = end;
              return { o, start, end, lane };
            });
            const width = 100 / Math.max(1, lanes.length);
            return (
              <div key={d} className="relative border-l border-border">
                {Array.from({ length: 24 }, (_, h) => (
                  <button
                    key={h}
                    aria-label={`New event ${formatDate(d, prefs)} ${h}:00`}
                    onClick={() => onSlot(d, `${String(h).padStart(2, "0")}:00`)}
                    className="block w-full border-b border-border/60 hover:bg-surface-raised/60"
                    style={{ height: HOUR_PX }}
                  />
                ))}
                {placed.map(({ o, start, end, lane }) => (
                  <button
                    key={o.key}
                    onClick={() => onEvent(o.eventId)}
                    className={`absolute overflow-hidden rounded border-l-4 px-1 text-left text-[11px] leading-tight ${SOFT[o.color]}`}
                    style={{ top: (start / 60) * HOUR_PX, height: ((end - start) / 60) * HOUR_PX - 2, left: `${lane * width}%`, width: `${width}%` }}
                  >
                    <span className="font-medium">{o.title}</span>
                    <br />
                    {formatClock(utcToZoned(new Date(o.startsAt), prefs.timeZone).time, prefs)}
                    {o.location ? ` · ${o.location}` : ""}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Agenda({ byDate, range, prefs, onEvent }: { byDate: Map<string, Occurrence[]>; range: { from: string; to: string }; prefs: DisplayPrefs; onEvent: (id: string) => void }) {
  const dates = [...byDate.keys()].filter((d) => d >= range.from && d < range.to).sort();
  if (dates.length === 0) return <EmptyState>No events in the next 60 days.</EmptyState>;
  return (
    <ol className="flex flex-col gap-4">
      {dates.map((d) => (
        <li key={d} className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">
            {relativeDay(d, prefs)} <span className="font-normal text-muted">· {formatDate(d, prefs)}</span>
          </h3>
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface">
            {byDate.get(d)!.map((o) => (
              <li key={o.key}>
                <button onClick={() => onEvent(o.eventId)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-surface-raised">
                  <span className={`size-2.5 shrink-0 rounded-full ${SWATCH[o.color]}`} />
                  <span className="w-24 shrink-0 text-xs text-muted">
                    {o.allDay ? "All day" : `${formatClock(utcToZoned(new Date(o.startsAt), prefs.timeZone).time, prefs)} – ${formatClock(utcToZoned(new Date(o.endsAt), prefs.timeZone).time, prefs)}`}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{o.title}</span>
                  {o.recurring && <Icon name="repeat" className="size-3.5 text-muted" />}
                  {o.location && <span className="hidden truncate text-xs text-muted sm:inline">{o.location}</span>}
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function CalendarList({ calendars, onChanged, onError }: { calendars: CalendarSchema[]; onChanged: () => void; onError: (m: string) => void }) {
  const [name, setName] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      onChanged();
    } catch (e) {
      onError(messageOf(e));
    }
  };
  return (
    <aside aria-label="Calendars" className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3 text-sm">
      <p className="font-medium">Calendars</p>
      {calendars.map((c) => (
        <div key={c.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={c.visible}
            aria-label={`Show ${c.name}`}
            onChange={(e) => run(() => api(`/api/v1/calendars/${c.id}`, { method: "PATCH", body: { visible: e.target.checked } }))}
            className="size-4"
          />
          <span className={`size-2.5 rounded-full ${SWATCH[c.color]}`} />
          <span className="flex-1 truncate">{c.name}</span>
          {!c.isDefault && (
            <button
              aria-label={`Delete ${c.name}`}
              className="text-muted"
              onClick={() => confirm(`Delete "${c.name}" and all its events?`) && run(() => api(`/api/v1/calendars/${c.id}`, { method: "DELETE" }))}
            >
              ✕
            </button>
          )}
        </div>
      ))}
      <form
        className="mt-1 flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const color = CALENDAR_COLORS[calendars.length % CALENDAR_COLORS.length];
          void run(() => api("/api/v1/calendars", { method: "POST", body: { name: name.trim(), color } }));
          setName("");
        }}
      >
        <Input aria-label="New calendar name" placeholder="New calendar" value={name} onChange={(e) => setName(e.target.value)} className="min-h-9 min-w-0 flex-1 text-sm" />
        <Button type="submit" variant="secondary" className="min-h-9 px-2" disabled={!name.trim()}>
          Add
        </Button>
      </form>
    </aside>
  );
}

const REMINDER_OPTIONS = [
  { label: "At start", minutes: 0 },
  { label: "10 minutes before", minutes: 10 },
  { label: "1 hour before", minutes: 60 },
  { label: "1 day before", minutes: 1440 },
  { label: "1 week before", minutes: 10080 },
];

type RepeatKind = "none" | Recurrence["freq"];

function EventDialog({
  initial,
  calendars,
  prefs,
  onClose,
  onSaved,
}: {
  initial: { event?: Event; date?: string; time?: string };
  calendars: CalendarSchema[];
  prefs: DisplayPrefs;
  onClose: () => void;
  onSaved: () => void;
}) {
  const e = initial.event;
  const startTime = initial.time ?? "09:00";
  const plusHour = `${String(Math.min(23, Number(startTime.slice(0, 2)) + 1)).padStart(2, "0")}:${startTime.slice(3)}`;
  const [form, setForm] = useState<EventInput>({
    calendarId: e?.calendarId ?? calendars.find((c) => c.isDefault)?.id,
    title: e?.title ?? "",
    description: e?.description ?? "",
    location: e?.location ?? "",
    allDay: e?.allDay ?? false,
    startDate: e?.startDate ?? initial.date ?? todayIn(prefs.timeZone),
    startTime: e?.startTime ?? startTime,
    endDate: e?.endDate ?? initial.date ?? todayIn(prefs.timeZone),
    endTime: e?.endTime ?? plusHour,
    timeZone: e?.timeZone,
    recurrence: e?.recurrence ?? null,
    reminderMinutes: e?.reminderMinutes ?? [10],
  });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<EventInput>) => setForm((f) => ({ ...f, ...patch }));
  const repeat: RepeatKind = form.recurrence?.freq ?? "none";

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setError(undefined);
    const body: EventInput = {
      ...form,
      location: form.location || null,
      startTime: form.allDay ? null : form.startTime,
      endTime: form.allDay ? null : form.endTime,
    };
    try {
      await api(e ? `/api/v1/events/${e.id}` : "/api/v1/events", { method: e ? "PUT" : "POST", body });
      onSaved();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  const other = async (path: string, method: string, question?: string) => {
    if (question && !confirm(question)) return;
    try {
      await api(`/api/v1/events/${e!.id}${path}`, { method });
      onSaved();
    } catch (err) {
      setError(messageOf(err));
    }
  };

  return (
    <Dialog open title={e ? "Edit event" : "New event"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Title">
          <Input required autoFocus maxLength={200} value={form.title} onChange={(x) => set({ title: x.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.allDay} onChange={(x) => set({ allDay: x.target.checked })} className="size-4" /> All day
        </label>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Starts">
            <Input
              type="date"
              required
              value={form.startDate}
              onChange={(x) => set({ startDate: x.target.value, ...(form.endDate < x.target.value ? { endDate: x.target.value } : {}) })}
            />
          </Field>
          {!form.allDay && (
            <Field label="Time">
              <Input type="time" required value={form.startTime ?? ""} onChange={(x) => set({ startTime: x.target.value })} />
            </Field>
          )}
          <Field label="Ends">
            <Input type="date" required min={form.startDate} value={form.endDate} onChange={(x) => set({ endDate: x.target.value })} />
          </Field>
          {!form.allDay && (
            <Field label="Time">
              <Input type="time" required value={form.endTime ?? ""} onChange={(x) => set({ endTime: x.target.value })} />
            </Field>
          )}
        </div>
        {e && e.timeZone !== prefs.timeZone && <p className="text-xs text-muted">Times are in {e.timeZone}.</p>}
        <div className="grid grid-cols-2 gap-2">
          <Field label="Repeat">
            <Select
              value={repeat}
              onChange={(x) => {
                const freq = x.target.value as RepeatKind;
                set({ recurrence: freq === "none" ? null : { freq, interval: 1, until: form.recurrence?.until ?? null } });
              }}
            >
              <option value="none">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </Select>
          </Field>
          {form.recurrence && (
            <Field label="Until (optional)">
              <Input
                type="date"
                min={form.startDate}
                value={form.recurrence.until ?? ""}
                onChange={(x) => set({ recurrence: { ...form.recurrence!, until: x.target.value || null } })}
              />
            </Field>
          )}
        </div>
        {form.recurrence?.freq === "weekly" && (
          <fieldset className="flex flex-wrap gap-1">
            <legend className="mb-1 text-sm font-medium">On</legend>
            {[1, 2, 3, 4, 5, 6, 0].map((day) => {
              const days = form.recurrence!.weekdays ?? [new Date(`${form.startDate}T00:00:00Z`).getUTCDay()];
              const on = days.includes(day);
              return (
                <button
                  type="button"
                  key={day}
                  aria-pressed={on}
                  onClick={() => {
                    const next = on ? days.filter((d) => d !== day) : [...days, day];
                    if (next.length) set({ recurrence: { ...form.recurrence!, weekdays: next } });
                  }}
                  className="size-9 rounded-full border border-border text-xs aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary"
                >
                  {weekdayName(addDays("2026-12-06", day), prefs.locale, "narrow")}
                </button>
              );
            })}
          </fieldset>
        )}
        <Field label="Calendar">
          <Select value={form.calendarId} onChange={(x) => set({ calendarId: x.target.value })}>
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Location">
          <Input maxLength={300} value={form.location ?? ""} onChange={(x) => set({ location: x.target.value })} />
        </Field>
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="mb-1 font-medium">Reminders</legend>
          {REMINDER_OPTIONS.map((r) => (
            <label key={r.minutes} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4"
                checked={form.reminderMinutes?.includes(r.minutes) ?? false}
                onChange={(x) =>
                  set({
                    reminderMinutes: x.target.checked ? [...(form.reminderMinutes ?? []), r.minutes] : (form.reminderMinutes ?? []).filter((m) => m !== r.minutes),
                  })
                }
              />
              {form.allDay && r.minutes === 0 ? "On the day (9:00)" : r.label}
            </label>
          ))}
        </fieldset>
        <Field label="Notes">
          <Textarea value={form.description} onChange={(x) => set({ description: x.target.value })} />
        </Field>
        {e?.recurrence && <p className="text-xs text-muted">Changes apply to every occurrence.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          {e && (
            <>
              <Button type="button" variant="secondary" onClick={() => other("/duplicate", "POST")}>
                Duplicate
              </Button>
              <Button type="button" variant="danger" onClick={() => other("", "DELETE", e.recurrence ? "Delete every occurrence of this event?" : undefined)}>
                Delete
              </Button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  );
}
