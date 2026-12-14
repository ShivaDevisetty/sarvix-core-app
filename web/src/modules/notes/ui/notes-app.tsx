"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Markdown } from "@/components/markdown";
import { Alert, Button, Chip, EmptyState, Input, Select, Textarea } from "@/components/ui";
import type { Note, NoteInput } from "@/contract/notes";
import { NOTE_COLORS } from "@/contract/notes";
import { api, messageOf } from "@/lib/api-client";
import { Attachments } from "@/modules/files/ui/attachments";
import { type DisplayPrefs, formatInstant, isoToLocalInput, localInputToIso, relativeDay } from "@/lib/format";
import { utcToZoned } from "@/lib/time";

type View = "active" | "archived" | "deleted";

export const NOTE_ACCENT: Record<string, string> = {
  default: "border-l-border",
  red: "border-l-red-500",
  orange: "border-l-orange-500",
  yellow: "border-l-yellow-400",
  green: "border-l-green-500",
  teal: "border-l-teal-500",
  blue: "border-l-blue-500",
  purple: "border-l-purple-500",
  pink: "border-l-pink-500",
  gray: "border-l-gray-400",
};

const newId = () => Math.random().toString(36).slice(2, 10);

export function NotesApp({ prefs, initialId }: { prefs: DisplayPrefs; initialId?: string }) {
  const router = useRouter();
  const [view, setView] = useState<View>("active");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | undefined>(initialId);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ view });
    if (q.trim()) params.set("q", q.trim());
    if (tag) params.set("tag", tag);
    try {
      const body = await api<{ notes: Note[]; tags: string[] }>(`/api/v1/notes?${params}`);
      setNotes(body.notes);
      setTags(body.tags);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, [view, q, tag]);

  useEffect(() => {
    const timer = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, q]);

  const select = (id: string | undefined) => {
    setSelectedId(id);
    router.replace(id ? `/notes/${id}` : "/notes", { scroll: false });
  };

  const create = async () => {
    try {
      const note = await api<Note>("/api/v1/notes", { method: "POST", body: {} });
      setView("active");
      setNotes((list) => [note, ...list]);
      select(note.id);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const replace = (note: Note) => setNotes((list) => list.map((n) => (n.id === note.id ? note : n)));
  const remove = (id: string) => {
    setNotes((list) => list.filter((n) => n.id !== id));
    if (selectedId === id) select(undefined);
  };

  const selected = notes.find((n) => n.id === selectedId);

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Notes</h1>
        <Button onClick={create}>
          <Icon name="plus" className="size-4" /> New note
        </Button>
      </header>
      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
        <section aria-label="Note list" className={`flex flex-col gap-3 ${selected ? "hidden md:flex" : ""}`}>
          <div role="tablist" aria-label="Show" className="grid grid-cols-3 rounded-lg border border-border p-1 text-sm">
            {(["active", "archived", "deleted"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className="rounded-md py-1.5 aria-selected:bg-primary/10 aria-selected:font-medium aria-selected:text-primary"
              >
                {v === "active" ? "Notes" : v === "archived" ? "Archive" : "Deleted"}
              </button>
            ))}
          </div>
          <Input type="search" placeholder="Search notes" aria-label="Search notes" value={q} onChange={(e) => setQ(e.target.value)} />
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <button
                  key={t}
                  aria-pressed={tag === t}
                  onClick={() => setTag(tag === t ? "" : t)}
                  className="rounded-full border border-border px-2.5 py-0.5 text-xs aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
                >
                  #{t}
                </button>
              ))}
            </div>
          )}
          {view === "deleted" && <p className="text-xs text-muted">Deleted notes are removed for good after 30 days.</p>}
          {loading ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : notes.length === 0 ? (
            <EmptyState>{q || tag ? "No notes match." : view === "active" ? "No notes yet. Start one with New note." : "Nothing here."}</EmptyState>
          ) : (
            <ul className="flex flex-col gap-2">
              {notes.map((note) => (
                <li key={note.id}>
                  <button
                    onClick={() => select(note.id)}
                    aria-current={note.id === selectedId ? "true" : undefined}
                    className={`flex w-full flex-col gap-1 rounded-xl border border-l-4 border-border bg-surface p-3 text-left hover:bg-surface-raised aria-[current=true]:ring-2 aria-[current=true]:ring-primary/40 ${NOTE_ACCENT[note.color]}`}
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      {note.pinned && <Icon name="pin" className="size-3.5 text-primary" />}
                      <span className="truncate">{note.title || "Untitled"}</span>
                    </span>
                    <span className="line-clamp-2 text-xs text-muted">
                      {note.body || note.checklist.map((c) => c.text).join(", ") || "No content"}
                    </span>
                    <span className="text-[11px] text-muted">{relativeDay(utcToZoned(new Date(note.updatedAt), prefs.timeZone).date, prefs)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Editor" className={selected ? "" : "hidden md:block"}>
          {selected ? (
            <NoteEditor key={selected.id} note={selected} prefs={prefs} onChange={replace} onRemoved={remove} onBack={() => select(undefined)} onError={setError} />
          ) : (
            <EmptyState>Choose a note, or start a new one.</EmptyState>
          )}
        </section>
      </div>
    </div>
  );
}

function NoteEditor({
  note,
  prefs,
  onChange,
  onRemoved,
  onBack,
  onError,
}: {
  note: Note;
  prefs: DisplayPrefs;
  onChange: (n: Note) => void;
  onRemoved: (id: string) => void;
  onBack: () => void;
  onError: (message: string) => void;
}) {
  const [draft, setDraft] = useState(note);
  const [preview, setPreview] = useState(false);
  const [status, setStatus] = useState<"saved" | "saving" | "unsaved">("saved");
  const pending = useRef<NoteInput>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const deleted = note.deletedAt !== null;

  const flush = useCallback(async () => {
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length === 0) return;
    setStatus("saving");
    try {
      const saved = await api<Note>(`/api/v1/notes/${note.id}`, { method: "PATCH", body: patch });
      onChange(saved);
      setStatus("saved");
    } catch (e) {
      setStatus("unsaved");
      onError(messageOf(e));
    }
  }, [note.id, onChange, onError]);

  useEffect(() => () => void flush(), [flush]);

  const update = (patch: NoteInput, immediate = false) => {
    setDraft((d) => ({ ...d, ...patch, ...(patch.archived !== undefined ? { archived: patch.archived } : {}) }) as Note);
    pending.current = { ...pending.current, ...patch };
    setStatus("unsaved");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, immediate ? 0 : 700);
  };

  const action = async (path: string, method: string, after: (n?: Note) => void) => {
    try {
      await flush();
      after(await api<Note>(`/api/v1/notes/${note.id}${path}`, { method }));
    } catch (e) {
      onError(messageOf(e));
    }
  };

  const setItem = (id: string, patch: Partial<Note["checklist"][number]>) =>
    update({ checklist: draft.checklist.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  return (
    <article className={`flex flex-col gap-3 rounded-2xl border border-l-4 border-border bg-surface p-4 ${NOTE_ACCENT[draft.color]}`}>
      <div className="flex flex-wrap items-center gap-1">
        <Button variant="ghost" className="md:hidden" onClick={onBack}>
          <Icon name="chevronLeft" className="size-4" /> Notes
        </Button>
        <span className="mr-auto text-xs text-muted" aria-live="polite">
          {deleted ? "In Recently Deleted" : status === "saved" ? `Saved · ${formatInstant(note.updatedAt, prefs)}` : status === "saving" ? "Saving…" : "Unsaved changes"}
        </span>
        {deleted ? (
          <>
            <Button variant="secondary" onClick={() => action("/restore", "POST", (n) => n && onChange(n))}>
              <Icon name="restore" className="size-4" /> Restore
            </Button>
            <Button
              variant="danger"
              onClick={() => confirm("Delete this note for good? This cannot be undone.") && action("", "DELETE", () => onRemoved(note.id))}
            >
              Delete forever
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" aria-pressed={draft.pinned} title={draft.pinned ? "Unpin" : "Pin"} onClick={() => update({ pinned: !draft.pinned }, true)}>
              <Icon name="pin" className={`size-4 ${draft.pinned ? "text-primary" : ""}`} />
              <span className="sr-only">{draft.pinned ? "Unpin" : "Pin"}</span>
            </Button>
            <Button variant="ghost" title={draft.archived ? "Unarchive" : "Archive"} onClick={() => update({ archived: !draft.archived }, true)}>
              <Icon name="archive" className="size-4" />
              <span className="sr-only">{draft.archived ? "Unarchive" : "Archive"}</span>
            </Button>
            <Button variant="ghost" title="Duplicate" onClick={() => action("/duplicate", "POST", (n) => n && onChange(n))}>
              <Icon name="copy" className="size-4" />
              <span className="sr-only">Duplicate</span>
            </Button>
            <a href={`/api/v1/notes/${note.id}/markdown`} className="rounded-lg px-3 py-2 text-sm hover:bg-surface-raised" title="Download as Markdown">
              .md
            </a>
            <Button variant="ghost" title="Delete" onClick={() => action("", "DELETE", () => onRemoved(note.id))}>
              <Icon name="trash" className="size-4" />
              <span className="sr-only">Delete</span>
            </Button>
          </>
        )}
      </div>

      <fieldset disabled={deleted} className="flex flex-col gap-3">
        <input
          aria-label="Title"
          placeholder="Title"
          value={draft.title}
          maxLength={200}
          onChange={(e) => update({ title: e.target.value })}
          className="bg-transparent text-xl font-semibold outline-none"
        />
        <div className="flex gap-2 text-xs">
          <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)} className="rounded px-2 py-1 aria-pressed:bg-surface-raised">
            Write
          </button>
          <button type="button" aria-pressed={preview} onClick={() => setPreview(true)} className="rounded px-2 py-1 aria-pressed:bg-surface-raised">
            Preview
          </button>
          <span className="ml-auto self-center text-muted">Markdown: **bold**, *italic*, # heading, - list</span>
        </div>
        {preview ? (
          <div className="min-h-40 rounded-lg border border-border p-3">
            <Markdown source={draft.body || "_Nothing written yet._"} />
          </div>
        ) : (
          <Textarea aria-label="Note" placeholder="Write something…" value={draft.body} onChange={(e) => update({ body: e.target.value })} className="min-h-48" />
        )}

        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium">Checklist</p>
          {draft.checklist.map((item) => (
            <div key={item.id} className="flex items-center gap-2">
              <input type="checkbox" aria-label={`Done: ${item.text || "item"}`} checked={item.done} onChange={(e) => setItem(item.id, { done: e.target.checked })} className="size-4" />
              <input
                aria-label="Checklist item"
                value={item.text}
                onChange={(e) => setItem(item.id, { text: e.target.value })}
                className={`flex-1 bg-transparent text-sm outline-none ${item.done ? "text-muted line-through" : ""}`}
              />
              <button type="button" aria-label="Remove item" onClick={() => update({ checklist: draft.checklist.filter((c) => c.id !== item.id) })} className="px-1 text-muted">
                ✕
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => update({ checklist: [...draft.checklist, { id: newId(), text: "", done: false }] })}
            className="self-start text-sm text-primary"
          >
            + Add item
          </button>
        </div>

        {!deleted && <Attachments module="note" recordId={note.id} />}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[8rem_minmax(0,1fr)_14rem]">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Colour</span>
            <Select value={draft.color} onChange={(e) => update({ color: e.target.value as Note["color"] }, true)}>
              {NOTE_COLORS.map((c) => (
                <option key={c} value={c}>
                  {c === "default" ? "None" : c[0].toUpperCase() + c.slice(1)}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Tags</span>
            <Input
              placeholder="home, ideas"
              defaultValue={draft.tags.join(", ")}
              onBlur={(e) => update({ tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) }, true)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Remind me</span>
            <Input
              type="datetime-local"
              value={isoToLocalInput(draft.remindAt, prefs.timeZone)}
              onChange={(e) => update({ remindAt: localInputToIso(e.target.value, prefs.timeZone) }, true)}
            />
          </label>
        </div>
        {draft.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {draft.tags.map((t) => (
              <Chip key={t}>#{t}</Chip>
            ))}
          </div>
        )}
      </fieldset>
    </article>
  );
}
