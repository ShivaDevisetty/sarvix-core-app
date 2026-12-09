import { KIND_LANDMARK, type Goal, type Landmark, type Milestone, type MilestoneKind } from "@/contract/journey";

/** Pure My Journey logic shared by the server and the web app (ported to Flutter). */

/** Hand-set progress wins; otherwise the share of steps done; done goals are 100. */
export function goalProgress(goal: Pick<Goal, "progress" | "steps" | "status">): number {
  if (goal.status === "done") return 100;
  if (goal.progress != null) return goal.progress;
  if (!goal.steps.length) return 0;
  return Math.round((goal.steps.filter((s) => s.done).length / goal.steps.length) * 100);
}

export function landmarkOf(m: Pick<Milestone, "kind" | "status">): Landmark {
  return m.status === "future" ? "observatory" : KIND_LANDMARK[m.kind as MilestoneKind];
}

const GOAL_KIND: Record<Goal["category"], MilestoneKind> = {
  personal: "achievement",
  career: "career",
  education: "education",
  travel: "travel",
  fitness: "fitness",
  home: "financial",
  vehicle: "financial",
  assets: "financial",
  financial: "financial",
};
export const milestoneKindForGoal = (category: Goal["category"]) => GOAL_KIND[category];

/** Years between two dates, to one decimal (employment duration and the like). */
export function yearsBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round((ms / (365.2425 * 86_400_000)) * 10) / 10;
}

/** Status a dated milestone has on a given day: future until it starts, present until it ends. */
export function statusOn(m: Pick<Milestone, "startDate" | "endDate">, today: string, ongoing = false): "past" | "present" | "future" {
  if (m.startDate && m.startDate > today) return "future";
  if (m.endDate ? m.endDate >= today : ongoing) return "present";
  return "past";
}
