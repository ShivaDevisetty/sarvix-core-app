import { LocalDate, LocalTime, Recurrence, Tags } from "./common";
import { z } from "./zod";

export const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;

const TaskFields = {
  id: z.string(),
  parentId: z.string().nullable(),
  title: z.string(),
  notes: z.string(),
  priority: z.enum(PRIORITIES),
  tags: z.array(z.string()),
  startDate: LocalDate.nullable(),
  dueDate: LocalDate.nullable(),
  dueTime: LocalTime.nullable(),
  inMyDay: z.boolean().describe("Added to My Day for today"),
  remindAt: z.iso.datetime().nullable(),
  recurrence: Recurrence.nullable(),
  completedAt: z.iso.datetime().nullable(),
  deletedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};

export const Subtask = z.object(TaskFields).openapi("Subtask");

export const Task = z
  .object({ ...TaskFields, subtasks: z.array(Subtask), overdue: z.boolean() })
  .openapi("Task");

export type Task = z.infer<typeof Task>;

export const TaskInput = z
  .object({
    title: z.string().trim().min(1).max(300),
    notes: z.string().max(20_000),
    priority: z.enum(PRIORITIES),
    tags: Tags,
    startDate: LocalDate.nullable(),
    dueDate: LocalDate.nullable(),
    dueTime: LocalTime.nullable(),
    inMyDay: z.boolean(),
    remindAt: z.iso.datetime({ offset: true }).nullable(),
    recurrence: Recurrence.nullable(),
    completed: z.boolean(),
    parentId: z.string().nullable().describe("Makes this a subtask; only on create"),
  })
  .partial()
  .strict()
  .openapi("TaskInput");

export type TaskInput = z.infer<typeof TaskInput>;

export const TASK_VIEWS = ["myday", "inbox", "today", "upcoming", "overdue", "all", "completed", "deleted"] as const;
export const TaskView = z.enum(TASK_VIEWS);

export const TaskList = z
  .object({
    today: LocalDate,
    tasks: z.array(Task),
    counts: z.record(z.enum(TASK_VIEWS), z.int()),
  })
  .openapi("TaskList");

export const BulkTaskRequest = z
  .object({
    ids: z.array(z.string()).min(1).max(200),
    action: z.enum(["complete", "reopen", "delete", "restore", "addToMyDay", "removeFromMyDay", "setPriority", "setDueDate"]),
    priority: z.enum(PRIORITIES).optional(),
    dueDate: LocalDate.nullable().optional(),
  })
  .strict()
  .openapi("BulkTaskRequest");

export type BulkTaskRequest = z.infer<typeof BulkTaskRequest>;
