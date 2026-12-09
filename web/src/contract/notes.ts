import { Tags } from "./common";
import { z } from "./zod";

export const NOTE_COLORS = ["default", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "gray"] as const;

export const ChecklistItem = z.object({
  id: z.string().min(1).max(40),
  text: z.string().max(500),
  done: z.boolean(),
});

export const Note = z
  .object({
    id: z.string(),
    title: z.string(),
    body: z.string().describe("Markdown"),
    checklist: z.array(ChecklistItem),
    color: z.enum(NOTE_COLORS),
    tags: z.array(z.string()),
    pinned: z.boolean(),
    remindAt: z.iso.datetime().nullable(),
    archived: z.boolean(),
    deletedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("Note");

export type Note = z.infer<typeof Note>;

export const NoteInput = z
  .object({
    title: z.string().max(200),
    body: z.string().max(100_000),
    checklist: z.array(ChecklistItem).max(200),
    color: z.enum(NOTE_COLORS),
    tags: Tags,
    pinned: z.boolean(),
    remindAt: z.iso.datetime({ offset: true }).nullable(),
    archived: z.boolean(),
  })
  .partial()
  .strict()
  .openapi("NoteInput");

export type NoteInput = z.infer<typeof NoteInput>;

export const NoteView = z.enum(["active", "archived", "deleted"]);

export const NoteList = z.object({ notes: z.array(Note), tags: z.array(z.string()) }).openapi("NoteList");
