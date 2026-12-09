import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { goalProgress, landmarkOf, statusOn } from "@/modules/journey/logic";
import { checklistProgress, mapAppLink, parseMapLink, project, tripBudget, tripPhase } from "@/modules/travel/logic";
import { bmi, bmiBand, estimated1rm, formatClock, mergeDay, pickSource, recipePer100, remaining, scaleNutrients, sumNutrients, toGrams, weekStart, weeklyAverages } from "./logic";

const vectors = (name: string) => JSON.parse(readFileSync(resolve(__dirname, `../../../../contract/test-vectors/${name}.json`), "utf8"));

describe("Fitness maths", () => {
  const v = vectors("fitness");
  it("matches the shared vectors", () => {
    for (const c of v.toGrams) expect(Math.round(toGrams(c.quantity, c.unit, c.servingGrams) * 1000) / 1000).toBe(c.grams);
    for (const c of v.scale) expect(scaleNutrients(c.per100, c.grams)).toEqual(c.out);
    expect(sumNutrients(v.sum.items)).toEqual(v.sum.out);
    expect(recipePer100(v.recipe.ingredients)).toEqual(v.recipe.out);
    expect(recipePer100(v.recipe.ingredients, v.recipe.cookedWeightG)).toEqual(v.recipe.outCooked);
    for (const c of v.bmi) expect(bmi(c.weightKg, c.heightCm)).toBe(c.bmi);
    for (const c of v.e1rm) expect(estimated1rm(c.weightKg, c.reps)).toBe(c.e1rm);
    expect(weeklyAverages(v.weekly.points)).toEqual(v.weekly.out);
    for (const c of v.mergeDay) expect(mergeDay(c.rows, c.priority)).toEqual(c.out);
  });

  it("works out values a person can check by hand", () => {
    expect(toGrams(2, "oz")).toBeCloseTo(56.699, 3);
    expect(scaleNutrients({ kcal: 200, protein: 10, carbs: 20, fat: 5, fiber: 2 }, 150)).toEqual({ kcal: 300, protein: 15, carbs: 30, fat: 7.5, fiber: 3 });
    expect(bmi(80, 180)).toBe(24.7);
    expect(bmiBand(24.7)).toBe("healthy");
    expect(bmiBand(31)).toBe("obese");
    expect(estimated1rm(100, 5)).toBe(116.7);
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(remaining({ kcal: 2000, protein: 100, carbs: 200, fat: 60, fiber: 30, waterMl: 2000 }, { kcal: 1500, protein: 80, carbs: 150, fat: 70, fiber: 10 }, 500)).toEqual({ kcal: 500, protein: 20, carbs: 50, fat: -10, fiber: 20, waterMl: 1500 });
    expect(pickSource([{ source: "apple_health" }, { source: "manual" }], ["apple_health"])?.source).toBe("manual");
    expect(formatClock(3725)).toBe("1:02:05");
    expect(formatClock(65)).toBe("1:05");
  });
});

describe("Travel logic", () => {
  const v = vectors("travel");
  it("matches the shared vectors", () => {
    for (const c of v.project) expect(project(c.lat, c.lng)).toEqual({ x: c.x, y: c.y });
    for (const c of v.links) expect(parseMapLink(c.url)).toEqual(c.out);
    for (const c of v.budget) expect(tripBudget(c.trip, c.expenses, c.today)).toEqual(c.out);
  });

  it("projects onto a 1000 × 520 map", () => {
    expect(project(0, 0)).toEqual({ x: 500, y: 260 });
    expect(project(0, 180).x).toBe(1000);
    expect(project(90, 0).y).toBe(0);
  });

  it("links to map apps and works out trip phases", () => {
    expect(mapAppLink("google", { name: "Louvre", lat: 48.86, lng: 2.33 })).toBe("https://www.google.com/maps/search/?api=1&query=48.86%2C2.33");
    expect(mapAppLink("apple", { name: "Louvre" }, true)).toBe("https://maps.apple.com/?daddr=Louvre");
    expect(tripPhase({ startDate: "2026-12-01", endDate: "2026-12-05", status: "booked" }, "2026-12-03")).toBe("current");
    expect(tripPhase({ startDate: "2026-12-10", endDate: "2026-12-12", status: "completed" }, "2026-12-03")).toBe("past");
    expect(checklistProgress([{ items: [{ done: true }, { done: false }] }, { items: [{ done: true }] }])).toEqual({ done: 2, total: 3 });
  });
});

describe("My Journey logic", () => {
  it("matches the shared vectors", () => {
    for (const c of vectors("journey").goalProgress) expect(goalProgress(c.goal)).toBe(c.out);
  });
  it("places milestones in the Realm and dates them", () => {
    expect(landmarkOf({ kind: "certification", status: "past" })).toBe("academy");
    expect(landmarkOf({ kind: "career", status: "future" })).toBe("observatory");
    expect(statusOn({ startDate: "2027-01-01", endDate: null }, "2026-12-09")).toBe("future");
    expect(statusOn({ startDate: "2020-01-01", endDate: "2027-01-01" }, "2026-12-09")).toBe("present");
    expect(statusOn({ startDate: "2020-01-01", endDate: null }, "2026-12-09", true)).toBe("present");
    expect(statusOn({ startDate: "2020-01-01", endDate: "2021-01-01" }, "2026-12-09")).toBe("past");
  });
});
