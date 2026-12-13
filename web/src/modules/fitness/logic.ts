import type { Nutrients, Targets } from "@/contract/fitness";

/**
 * Pure Fitness maths shared by the server, the web app and (ported) Flutter.
 * contract/test-vectors/fitness.json holds the cases both platforms must pass.
 */

export const OZ_G = 28.349523125;
export const LB_KG = 0.45359237;
export const IN_CM = 2.54;

const round = (v: number, places = 1) => {
  const f = 10 ** places;
  return Math.round(v * f) / f;
};

export const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };

/** Grams for a quantity in a unit. Pieces and servings use the chosen serving's grams. */
export function toGrams(quantity: number, unit: "g" | "ml" | "oz" | "piece" | "serving", servingGrams?: number | null): number {
  switch (unit) {
    case "g":
    case "ml":
      return quantity;
    case "oz":
      return quantity * OZ_G;
    default:
      return quantity * (servingGrams ?? 100);
  }
}

/** Nutrients for `grams` of a food described per 100 g. */
export function scaleNutrients(per100: Nutrients, grams: number): Nutrients {
  const f = grams / 100;
  const out: Nutrients = {
    kcal: round(per100.kcal * f, 0),
    protein: round(per100.protein * f),
    carbs: round(per100.carbs * f),
    fat: round(per100.fat * f),
    fiber: round((per100.fiber ?? 0) * f),
  };
  if (per100.sugar != null) out.sugar = round(per100.sugar * f);
  if (per100.sodiumMg != null) out.sodiumMg = round(per100.sodiumMg * f, 0);
  return out;
}

export function sumNutrients(items: Nutrients[]): Nutrients {
  const t = items.reduce(
    (a, n) => ({ kcal: a.kcal + n.kcal, protein: a.protein + n.protein, carbs: a.carbs + n.carbs, fat: a.fat + n.fat, fiber: a.fiber + (n.fiber ?? 0) }),
    { ...ZERO },
  );
  return { kcal: round(t.kcal, 0), protein: round(t.protein), carbs: round(t.carbs), fat: round(t.fat), fiber: round(t.fiber) };
}

/** Per-100 g values of a recipe from its ingredients' weights. */
export function recipePer100(ingredients: Array<{ grams: number; per100: Nutrients }>, cookedWeightG?: number | null): Nutrients {
  const total = sumNutrients(ingredients.map((i) => scaleNutrients(i.per100, i.grams)));
  const weight = cookedWeightG ?? ingredients.reduce((a, i) => a + i.grams, 0);
  if (weight <= 0) return { ...ZERO };
  return scaleNutrients(total, (100 / weight) * 100);
}

export function remaining(targets: Targets, intake: Nutrients, waterMl: number) {
  return {
    kcal: round(targets.kcal - intake.kcal, 0),
    protein: round(targets.protein - intake.protein),
    carbs: round(targets.carbs - intake.carbs),
    fat: round(targets.fat - intake.fat),
    fiber: round(targets.fiber - (intake.fiber ?? 0)),
    waterMl: targets.waterMl - waterMl,
  };
}

export function bmi(weightKg: number, heightCm: number): number | null {
  if (!weightKg || !heightCm) return null;
  const m = heightCm / 100;
  return round(weightKg / (m * m));
}

export function bmiBand(value: number | null): "under" | "healthy" | "over" | "obese" | null {
  if (value == null) return null;
  if (value < 18.5) return "under";
  if (value < 25) return "healthy";
  if (value < 30) return "over";
  return "obese";
}

/** Epley estimate of a one-rep max. */
export function estimated1rm(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return round(weightKg);
  return round(weightKg * (1 + reps / 30));
}

/** Monday of the ISO week holding `date` (YYYY-MM-DD). */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

/** Average value per ISO week, oldest first. */
export function weeklyAverages(points: Array<{ date: string; value: number }>): Array<{ week: string; avg: number }> {
  const groups = new Map<string, number[]>();
  for (const p of points) groups.set(weekStart(p.date), [...(groups.get(weekStart(p.date)) ?? []), p.value]);
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week, v]) => ({ week, avg: round(v.reduce((a, b) => a + b, 0) / v.length) }));
}

/**
 * Picks one source per day so steps and other totals are never counted twice:
 * manual entries win, then the person's source order, then whichever was
 * recorded first.
 */
export function pickSource<T extends { source: string }>(rows: T[], priority: string[]): T | null {
  if (!rows.length) return null;
  const rank = (s: string) => (s === "manual" ? -1 : priority.includes(s) ? priority.indexOf(s) : priority.length);
  return [...rows].sort((a, b) => rank(a.source) - rank(b.source))[0];
}

/**
 * Merges one day's rows field by field: each field comes from the most trusted
 * source that has it.
 */
export function mergeDay<T extends { source: string }>(rows: T[], priority: string[]): Partial<T> {
  const rank = (s: string) => (s === "manual" ? -1 : priority.includes(s) ? priority.indexOf(s) : priority.length);
  const ordered = [...rows].sort((a, b) => rank(a.source) - rank(b.source));
  const out: Record<string, unknown> = {};
  for (const row of ordered) for (const [k, v] of Object.entries(row)) if (out[k] == null && v != null) out[k] = v;
  return out as Partial<T>;
}

/** Training volume of one set: weight × reps (bodyweight sets count reps only). */
export function setVolume(set: { reps?: number | null; weightKg?: number | null }): number {
  if (!set.reps) return 0;
  return set.weightKg ? set.weightKg * set.reps : set.reps;
}

export const kgToLb = (kg: number) => round(kg / LB_KG);
export const lbToKg = (lb: number) => round(lb * LB_KG, 2);
export const cmToIn = (cm: number) => round(cm / IN_CM);

export function formatWeight(kg: number | null | undefined, units: "metric" | "imperial"): string {
  if (kg == null) return "—";
  return units === "imperial" ? `${kgToLb(kg)} lb` : `${round(kg)} kg`;
}

export function formatDuration(min: number | null | undefined): string {
  if (min == null) return "—";
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}
