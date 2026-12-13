import { LocalDate, LocalTime, Tags } from "./common";
import { z } from "./zod";

/**
 * Fitness (docs/adr/0015). Ordinary account data, kept per account. Weights are
 * stored in kilograms, lengths in centimetres or metres, energy in kcal and
 * water in millilitres; the device converts for display.
 */

const Num = (max = 100_000) => z.number().min(0).max(max);
const Meta = { id: z.string(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const MUSCLE_GROUPS = ["chest", "back", "shoulders", "biceps", "triceps", "forearms", "core", "glutes", "quads", "hamstrings", "calves", "full_body", "cardio"] as const;
export const EXERCISE_TYPES = ["strength", "bodyweight", "cardio", "mobility", "sport"] as const;
export const EQUIPMENT = ["none", "barbell", "dumbbell", "kettlebell", "machine", "cable", "band", "bench", "pullup_bar", "cardio_machine", "other"] as const;

export const ExerciseInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    type: z.enum(EXERCISE_TYPES),
    muscles: z.array(z.enum(MUSCLE_GROUPS)).min(1).max(6),
    equipment: z.enum(EQUIPMENT),
    instructions: z.string().max(2000).default(""),
  })
  .strict()
  .openapi("ExerciseInput");
export const Exercise = ExerciseInput.extend({ ...Meta, custom: z.boolean() }).openapi("Exercise");
export type Exercise = z.infer<typeof Exercise>;

export const PlannedSet = z.object({
  reps: z.int().min(0).max(1000).nullish(),
  weightKg: Num(1000).nullish(),
  durationSec: z.int().min(0).max(86_400).nullish(),
  distanceM: Num(1_000_000).nullish(),
});

export const RoutineExercise = z.object({
  exerciseId: z.string().min(1).max(60),
  sets: z.array(PlannedSet).min(1).max(30),
  restSec: z.int().min(0).max(1800).default(90),
  notes: z.string().max(500).default(""),
});

export const RoutineInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    notes: z.string().max(2000).default(""),
    durationMin: z.int().min(0).max(600).nullish(),
    exercises: z.array(RoutineExercise).max(40),
    reminderTime: LocalTime.nullish(),
  })
  .strict()
  .openapi("RoutineInput");
export const Routine = RoutineInput.extend(Meta).openapi("Routine");
export type Routine = z.infer<typeof Routine>;

/** One weekday of the repeating weekly plan; 0 = Sunday. */
export const PlanDay = z.object({ weekday: z.int().min(0).max(6), routineId: z.string().nullable(), rest: z.boolean() }).openapi("PlanDay");
export const WeeklyPlan = z.object({ days: z.array(PlanDay).max(7), repeat: z.boolean() }).openapi("WeeklyPlan");
export type WeeklyPlan = z.infer<typeof WeeklyPlan>;

export const LoggedSet = PlannedSet.extend({ done: z.boolean().default(false), rpe: z.number().min(0).max(10).nullish() });
export const SessionExercise = z.object({
  exerciseId: z.string().min(1).max(60),
  name: z.string().max(80),
  notes: z.string().max(1000).default(""),
  restSec: z.int().min(0).max(1800).default(90),
  sets: z.array(LoggedSet).max(50),
});

export const SESSION_STATUS = ["planned", "in_progress", "paused", "completed", "skipped"] as const;
export const WorkoutInput = z
  .object({
    date: LocalDate,
    name: z.string().trim().min(1).max(80),
    routineId: z.string().nullish(),
    status: z.enum(SESSION_STATUS).default("planned"),
    startedAt: z.iso.datetime({ offset: true }).nullish(),
    endedAt: z.iso.datetime({ offset: true }).nullish(),
    pausedSec: z.int().min(0).max(86_400).default(0),
    exercises: z.array(SessionExercise).max(40).default([]),
    notes: z.string().max(4000).default(""),
    cardio: z.enum(["run", "walk", "cycle", "swim", "row", "hike", "other"]).nullish(),
    distanceM: Num(1_000_000).nullish(),
    calories: Num(20_000).nullish(),
    avgHr: z.int().min(20).max(250).nullish(),
    maxHr: z.int().min(20).max(250).nullish(),
    source: z.string().max(40).default("manual"),
    externalId: z.string().max(200).nullish(),
  })
  .strict()
  .openapi("WorkoutInput");
export const Workout = WorkoutInput.extend(Meta).openapi("Workout");
export type Workout = z.infer<typeof Workout>;

export const Nutrients = z
  .object({
    kcal: Num(10_000),
    protein: Num(1000),
    carbs: Num(1000),
    fat: Num(1000),
    fiber: Num(1000).default(0),
    sugar: Num(1000).nullish(),
    sodiumMg: Num(100_000).nullish(),
  })
  .openapi("Nutrients");
export type Nutrients = z.infer<typeof Nutrients>;

export const Serving = z.object({ label: z.string().min(1).max(40), grams: z.number().positive().max(10_000) });
export const FOOD_SOURCES = ["user", "off", "usda"] as const;

export const FoodInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    brand: z.string().max(80).default(""),
    barcode: z.string().regex(/^\d{6,14}$/).nullish(),
    per100: Nutrients.describe("Per 100 g, or 100 ml for drinks"),
    servings: z.array(Serving).max(10).default([]),
    state: z.enum(["any", "raw", "cooked"]).default("any"),
    liquid: z.boolean().default(false),
    /** Recipe ingredients; per100 is then worked out from them. */
    ingredients: z.array(z.object({ foodId: z.string(), name: z.string().max(120), grams: z.number().positive().max(10_000), per100: Nutrients })).max(60).nullish(),
    notes: z.string().max(1000).default(""),
  })
  .strict()
  .openapi("FoodInput");
export const Food = FoodInput.extend({
  ...Meta,
  source: z.enum(FOOD_SOURCES),
  externalId: z.string().nullable(),
  favorite: z.boolean(),
  mine: z.boolean(),
  attribution: z.string().nullable(),
}).openapi("Food");
export type Food = z.infer<typeof Food>;

export const FoodSearch = z.object({ foods: z.array(Food), sources: z.array(z.object({ source: z.enum(FOOD_SOURCES), ok: z.boolean() })) }).openapi("FoodSearch");

export const UNITS = ["g", "ml", "oz", "piece", "serving"] as const;
export const FoodEntryInput = z
  .object({
    date: LocalDate,
    meal: z.string().min(1).max(40).describe("breakfast, lunch, dinner, snacks or a custom meal key"),
    foodId: z.string().nullish(),
    name: z.string().trim().min(1).max(120),
    quantity: z.number().positive().max(100_000),
    unit: z.enum(UNITS),
    servingLabel: z.string().max(40).nullish(),
    grams: z.number().min(0).max(100_000),
    nutrients: Nutrients.describe("Snapshot for the logged quantity"),
    planned: z.boolean().default(false),
    notes: z.string().max(1000).default(""),
  })
  .strict()
  .openapi("FoodEntryInput");
export const FoodEntry = FoodEntryInput.extend(Meta).openapi("FoodEntry");
export type FoodEntry = z.infer<typeof FoodEntry>;

export const SavedMealInput = z
  .object({ name: z.string().trim().min(1).max(80), items: z.array(FoodEntryInput.omit({ date: true, meal: true, planned: true })).min(1).max(40) })
  .strict()
  .openapi("SavedMealInput");
export const SavedMeal = SavedMealInput.extend(Meta).openapi("SavedMeal");

export const WaterInput = z.object({ date: LocalDate, ml: z.int().min(1).max(10_000) }).strict().openapi("WaterInput");
export const Water = WaterInput.extend(Meta).openapi("Water");

export const Targets = z
  .object({ kcal: Num(10_000), protein: Num(1000), carbs: Num(1000), fat: Num(1000), fiber: Num(1000), waterMl: Num(20_000) })
  .openapi("Targets");
export type Targets = z.infer<typeof Targets>;

export const DietPeriodInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    startDate: LocalDate,
    endDate: LocalDate.nullish(),
    targets: Targets,
    trainingDay: Targets.nullish(),
    restDay: Targets.nullish(),
    notes: z.string().max(2000).default(""),
  })
  .strict()
  .openapi("DietPeriodInput");
export const DietPeriod = DietPeriodInput.extend(Meta).openapi("DietPeriod");

export const SLEEP_STAGES = z.object({ awake: Num(1440), light: Num(1440), deep: Num(1440), rem: Num(1440) }).partial();
export const ActivityInput = z
  .object({
    date: LocalDate,
    source: z.string().min(1).max(40).default("manual"),
    steps: z.int().min(0).max(300_000).nullish(),
    walkM: Num(500_000).nullish(),
    runM: Num(500_000).nullish(),
    activeKcal: Num(20_000).nullish(),
    restingKcal: Num(20_000).nullish(),
    exerciseMin: Num(1440).nullish(),
    heartRate: z.int().min(20).max(250).nullish(),
    restingHr: z.int().min(20).max(250).nullish(),
    hrv: Num(500).nullish(),
    sleepMin: Num(1440).nullish(),
    sleepStages: SLEEP_STAGES.nullish(),
    spo2: z.number().min(50).max(100).nullish(),
    respRate: z.number().min(1).max(80).nullish(),
    recovery: z.int().min(0).max(100).nullish(),
  })
  .strict()
  .openapi("ActivityInput");
export const Activity = ActivityInput.extend(Meta).openapi("Activity");
export type Activity = z.infer<typeof Activity>;

export const BodyEntryInput = z
  .object({
    date: LocalDate,
    weightKg: Num(700).nullish(),
    bodyFatPct: z.number().min(1).max(80).nullish(),
    leanKg: Num(700).nullish(),
    fatKg: Num(700).nullish(),
    muscleKg: Num(700).nullish(),
    heightCm: z.number().min(40).max(260).nullish(),
    measurements: z.record(z.string().max(40), z.number().min(0).max(1000)).default({}).describe("Centimetres, keyed by name (waist, chest, arm…)"),
    notes: z.string().max(2000).default(""),
    source: z.string().max(40).default("manual"),
  })
  .strict()
  .openapi("BodyEntryInput");
export const BodyEntry = BodyEntryInput.extend(Meta).openapi("BodyEntry");
export type BodyEntry = z.infer<typeof BodyEntry>;

export const Marker = z.object({
  name: z.string().trim().min(1).max(80),
  value: z.number().min(-1_000_000).max(1_000_000),
  unit: z.string().max(20).default(""),
  low: z.number().nullish(),
  high: z.number().nullish(),
});
export const REPORT_KINDS = ["dexa", "blood", "general", "medical"] as const;
export const HealthReportInput = z
  .object({
    kind: z.enum(REPORT_KINDS),
    title: z.string().trim().min(1).max(120),
    date: LocalDate,
    nextDue: LocalDate.nullish(),
    provider: z.string().max(120).default(""),
    markers: z.array(Marker).max(200).default([]),
    dexa: z
      .object({
        bodyFatPct: z.number().min(1).max(80).nullish(),
        fatKg: Num(700).nullish(),
        leanKg: Num(700).nullish(),
        boneDensity: z.number().min(0).max(5).nullish(),
        tScore: z.number().min(-10).max(10).nullish(),
        visceralFatG: Num(20_000).nullish(),
      })
      .nullish(),
    notes: z.string().max(10_000).default(""),
    tags: Tags.default([]),
    reminderDays: z.array(z.int().min(0).max(365)).max(5).default([14, 1]),
  })
  .strict()
  .openapi("HealthReportInput");
export const HealthReport = HealthReportInput.extend(Meta).openapi("HealthReport");
export type HealthReport = z.infer<typeof HealthReport>;

export const DASHBOARD_TILES = ["workout", "steps", "weight", "bodyFat", "restingHr", "calories", "macros", "water", "weekly", "sleep"] as const;
export const DEFAULT_MEALS = [
  { key: "breakfast", name: "Breakfast" },
  { key: "lunch", name: "Lunch" },
  { key: "dinner", name: "Dinner" },
  { key: "snacks", name: "Snacks" },
];

export const FitnessProfile = z
  .object({
    units: z.enum(["metric", "imperial"]),
    heightCm: z.number().min(40).max(260).nullable(),
    birthYear: z.int().min(1900).max(2100).nullable(),
    sex: z.enum(["female", "male", "unspecified"]),
    stepGoal: z.int().min(0).max(100_000),
    exerciseMinGoal: z.int().min(0).max(1440),
    activeKcalGoal: z.int().min(0).max(10_000),
    sleepGoalMin: z.int().min(0).max(1440),
    targets: Targets,
    trainingDay: Targets.nullable(),
    restDay: Targets.nullable(),
    targetWeightKg: z.number().min(20).max(400).nullable(),
    targetBodyFatPct: z.number().min(2).max(60).nullable(),
    weightBandKg: z.number().min(0).max(20).nullable().describe("Plus or minus around the target"),
    meals: z.array(z.object({ key: z.string().min(1).max(40), name: z.string().min(1).max(40) })).min(1).max(10),
    tiles: z.array(z.enum(DASHBOARD_TILES)).max(10),
    hidden: z.array(z.enum(["workouts", "nutrition", "activity", "body", "reports"])).max(5),
    favorites: z.array(z.string()).max(500),
    sourcePriority: z.array(z.string().max(40)).max(10).describe("Most trusted first; manual entries always win"),
    restTimerSec: z.int().min(0).max(1800),
    workoutReminders: z.boolean(),
    reportReminders: z.boolean(),
    foodSources: z.array(z.enum(["off", "usda"])).max(2),
  })
  .openapi("FitnessProfile");
export type FitnessProfile = z.infer<typeof FitnessProfile>;

export const DEFAULT_PROFILE: FitnessProfile = {
  units: "metric",
  heightCm: null,
  birthYear: null,
  sex: "unspecified",
  stepGoal: 8000,
  exerciseMinGoal: 30,
  activeKcalGoal: 500,
  sleepGoalMin: 480,
  targets: { kcal: 2200, protein: 120, carbs: 250, fat: 70, fiber: 30, waterMl: 2500 },
  trainingDay: null,
  restDay: null,
  targetWeightKg: null,
  targetBodyFatPct: null,
  weightBandKg: null,
  meals: DEFAULT_MEALS,
  tiles: ["workout", "steps", "calories", "macros", "water", "weight", "weekly"],
  hidden: [],
  favorites: [],
  sourcePriority: ["apple_health", "health_connect"],
  restTimerSec: 90,
  workoutReminders: true,
  reportReminders: true,
  foodSources: ["off", "usda"],
};

export const HEALTH_TYPES = [
  "steps", "distance", "active_energy", "resting_energy", "exercise_minutes", "heart_rate", "resting_heart_rate",
  "hrv", "sleep", "blood_oxygen", "respiratory_rate", "weight", "body_fat",
] as const;
export const HealthSyncRequest = z
  .object({
    deviceId: z.string().min(1).max(80),
    platform: z.enum(["apple_health", "health_connect"]),
    types: z.array(z.enum(HEALTH_TYPES)).max(HEALTH_TYPES.length),
    days: z.array(ActivityInput.omit({ source: true })).max(400),
    body: z.array(BodyEntryInput.pick({ date: true, weightKg: true, bodyFatPct: true })).max(400),
    workouts: z
      .array(z.object({ externalId: z.string().min(1).max(200), date: LocalDate, name: z.string().max(80), cardio: WorkoutInput.shape.cardio, startedAt: z.iso.datetime({ offset: true }), endedAt: z.iso.datetime({ offset: true }), distanceM: Num(1_000_000).nullish(), calories: Num(20_000).nullish(), avgHr: z.int().min(20).max(250).nullish() }))
      .max(500),
  })
  .strict()
  .openapi("HealthSyncRequest");
export const HealthConnection = z
  .object({
    deviceId: z.string(),
    platform: z.string(),
    types: z.array(z.string()),
    connected: z.boolean(),
    lastSyncAt: z.iso.datetime().nullable(),
    history: z.array(z.object({ at: z.iso.datetime(), days: z.int(), workouts: z.int(), body: z.int() })),
  })
  .openapi("HealthConnection");
export const HealthConnectionList = z.object({ connections: z.array(HealthConnection) }).openapi("HealthConnectionList");

export const Range = z.object({ from: LocalDate, to: LocalDate });

export const DaySummary = z.object({
  date: LocalDate,
  steps: z.number().nullable(),
  activeKcal: z.number().nullable(),
  restingKcal: z.number().nullable(),
  exerciseMin: z.number().nullable(),
  sleepMin: z.number().nullable(),
  restingHr: z.number().nullable(),
  heartRate: z.number().nullable(),
  hrv: z.number().nullable(),
  intake: Nutrients,
  waterMl: z.number(),
  weightKg: z.number().nullable(),
  bodyFatPct: z.number().nullable(),
  workouts: z.int(),
  trainingDay: z.boolean(),
  targets: Targets,
});
export type DaySummary = z.infer<typeof DaySummary>;

export const Insights = z
  .object({
    from: LocalDate,
    to: LocalDate,
    days: z.array(DaySummary),
    averages: z.object({ steps: z.number().nullable(), kcal: z.number().nullable(), protein: z.number().nullable(), fiber: z.number().nullable(), waterMl: z.number().nullable(), sleepMin: z.number().nullable(), restingHr: z.number().nullable() }),
    weeklyWeight: z.array(z.object({ week: LocalDate, avgKg: z.number() })),
    workouts: z.object({ completed: z.int(), planned: z.int(), skipped: z.int(), consistency: z.number().nullable(), minutes: z.number() }),
    volumeByMuscle: z.record(z.string(), z.number()).describe("kg × reps per muscle group"),
    records: z.array(z.object({ exerciseId: z.string(), name: z.string(), weightKg: z.number(), reps: z.int(), date: LocalDate, estimated1rm: z.number() })),
    energyBalance: z.number().nullable().describe("Average daily intake minus expenditure"),
    dietPeriods: z.array(z.object({ id: z.string(), name: z.string(), days: z.int(), avgKcal: z.number().nullable(), avgProtein: z.number().nullable(), weightChangeKg: z.number().nullable() })),
    goal: z.object({ targetWeightKg: z.number().nullable(), currentKg: z.number().nullable(), startKg: z.number().nullable(), progress: z.number().nullable() }),
  })
  .openapi("FitnessInsights");
export type Insights = z.infer<typeof Insights>;

export const FitnessOverview = z
  .object({
    today: DaySummary,
    todayWorkout: Workout.nullable(),
    week: z.array(DaySummary),
    profile: FitnessProfile,
    lastSync: z.iso.datetime().nullable(),
  })
  .openapi("FitnessOverview");

export const CopyEntriesRequest = z
  .object({ from: LocalDate, to: LocalDate, meal: z.string().max(40).nullish(), toMeal: z.string().max(40).nullish(), planned: z.boolean().optional() })
  .strict()
  .openapi("CopyEntriesRequest");
export const LogMealRequest = z.object({ date: LocalDate, meal: z.string().min(1).max(40) }).strict().openapi("LogMealRequest");
export type HealthSyncRequest = z.infer<typeof HealthSyncRequest>;
export type FoodInput = z.infer<typeof FoodInput>;
export type WorkoutInput = z.infer<typeof WorkoutInput>;
export type RoutineInput = z.infer<typeof RoutineInput>;
export type SavedMeal = z.infer<typeof SavedMeal>;
export type DietPeriod = z.infer<typeof DietPeriod>;
export type Water = z.infer<typeof Water>;
export type HealthConnection = z.infer<typeof HealthConnection>;
export type FitnessOverview = z.infer<typeof FitnessOverview>;
