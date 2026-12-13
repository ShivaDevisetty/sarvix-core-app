import { LocalDate, Tags } from "./common";
import { z } from "./zod";

/**
 * My Journey. Personal only: no public profiles, sharing or resume generation.
 * Links to other modules are references, never copies.
 */

const Meta = { id: z.string(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const MILESTONE_KINDS = [
  "childhood", "education", "career", "promotion", "career_break", "certification", "course", "skill", "project",
  "achievement", "life_event", "sport", "fitness", "travel", "financial", "residence", "custom",
] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

export const LANDMARKS = ["academy", "guild", "arena", "harbour", "treasury", "hearth", "observatory"] as const;
export type Landmark = (typeof LANDMARKS)[number];

/** Which Realm landmark a milestone kind lives at. Future goals go to the Observatory. */
export const KIND_LANDMARK: Record<MilestoneKind, Landmark> = {
  childhood: "hearth",
  education: "academy",
  certification: "academy",
  course: "academy",
  skill: "academy",
  career: "guild",
  promotion: "guild",
  career_break: "guild",
  project: "guild",
  achievement: "arena",
  sport: "arena",
  fitness: "arena",
  travel: "harbour",
  residence: "harbour",
  financial: "treasury",
  life_event: "hearth",
  custom: "hearth",
};

export const SOURCE_TYPES = ["trip", "workout", "goal", "health_report", "cashflow"] as const;

export const MilestoneInput = z
  .object({
    kind: z.enum(MILESTONE_KINDS),
    title: z.string().trim().min(1).max(160),
    startDate: LocalDate.nullish(),
    endDate: LocalDate.nullish(),
    status: z.enum(["past", "present", "future"]).default("past"),
    location: z.string().max(160).default(""),
    country: z.string().regex(/^[A-Z]{2}$/).nullish(),
    organisation: z.string().max(160).default(""),
    role: z.string().max(160).default(""),
    description: z.string().max(20_000).default(""),
    tags: Tags.default([]),
    chapterId: z.string().nullish(),
    defining: z.boolean().default(false),
    expiryDate: LocalDate.nullish().describe("Certifications"),
    remind: z.boolean().default(false).describe("Calendar event and reminders on the date or expiry"),
    reminderDays: z.array(z.int().min(0).max(365)).max(5).default([30, 7]),
    source: z.object({ type: z.enum(SOURCE_TYPES), id: z.string().min(1).max(60) }).nullish(),
  })
  .strict()
  .openapi("MilestoneInput");
export const Milestone = MilestoneInput.extend(Meta).openapi("Milestone");
export type Milestone = z.infer<typeof Milestone>;

export const GOAL_CATEGORIES = ["personal", "career", "education", "travel", "fitness", "home", "vehicle", "assets", "financial"] as const;
export const GoalStep = z.object({
  id: z.string().min(1).max(40),
  text: z.string().trim().min(1).max(200),
  done: z.boolean().default(false),
  dueDate: LocalDate.nullish(),
  taskId: z.string().nullish().describe("The To-Do task made from this step"),
});
export const GoalInput = z
  .object({
    category: z.enum(GOAL_CATEGORIES),
    title: z.string().trim().min(1).max(160),
    description: z.string().max(10_000).default(""),
    targetDate: LocalDate.nullish(),
    status: z.enum(["dream", "planned", "in_progress", "done", "dropped"]).default("dream"),
    progress: z.int().min(0).max(100).nullish().describe("Set by hand; otherwise worked out from the steps"),
    steps: z.array(GoalStep).max(100).default([]),
    tags: Tags.default([]),
  })
  .strict()
  .openapi("GoalInput");
export const Goal = GoalInput.extend({
  ...Meta,
  completedAt: z.iso.datetime().nullable(),
  milestoneId: z.string().nullable(),
  reschedules: z.array(z.object({ from: LocalDate.nullable(), to: LocalDate.nullable(), at: z.iso.datetime() })),
}).openapi("Goal");
export type Goal = z.infer<typeof Goal>;

export const ChapterInput = z
  .object({
    title: z.string().trim().min(1).max(120),
    startDate: LocalDate,
    endDate: LocalDate.nullish(),
    description: z.string().max(10_000).default(""),
    color: z.enum(["blue", "green", "orange", "purple", "teal", "pink", "gray"]).default("blue"),
  })
  .strict()
  .openapi("ChapterInput");
export const Chapter = ChapterInput.extend(Meta).openapi("Chapter");
export type Chapter = z.infer<typeof Chapter>;

export const SkillInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    category: z.string().max(40).default(""),
    level: z.int().min(1).max(5),
    since: LocalDate.nullish(),
    lastUsed: LocalDate.nullish(),
    notes: z.string().max(2000).default(""),
  })
  .strict()
  .openapi("SkillInput");
export const Skill = SkillInput.extend(Meta).openapi("Skill");
export type Skill = z.infer<typeof Skill>;

export const ReviewInput = z
  .object({
    year: z.int().min(1900).max(2200),
    summary: z.string().max(20_000).default(""),
    highlights: z.string().max(20_000).default(""),
    lessons: z.string().max(20_000).default(""),
    gratitude: z.string().max(20_000).default(""),
    nextYear: z.string().max(20_000).default(""),
    definingIds: z.array(z.string()).max(20).default([]),
  })
  .strict()
  .openapi("ReviewInput");
export const Review = ReviewInput.extend(Meta).openapi("Review");
export type Review = z.infer<typeof Review>;

export const JourneyPrefs = z.object({ appearance: z.enum(["auto", "dawn", "day", "twilight"]) }).openapi("JourneyPrefs");
export type JourneyPrefs = z.infer<typeof JourneyPrefs>;

export const JourneyOverview = z
  .object({
    milestones: z.array(Milestone),
    goals: z.array(Goal),
    chapters: z.array(Chapter),
    counts: z.object({ past: z.int(), present: z.int(), future: z.int(), goals: z.int(), done: z.int() }),
    landmarks: z.record(z.enum(LANDMARKS), z.int()),
    prefs: JourneyPrefs,
  })
  .openapi("JourneyOverview");

export const StepToTaskRequest = z.object({ stepId: z.string() }).strict().openapi("StepToTaskRequest");
