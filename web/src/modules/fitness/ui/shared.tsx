"use client";

import type { Exercise, FitnessProfile } from "@/contract/fitness";
import { useLoad } from "@/modules/life/ui/kit";

export const FITNESS_NAV = [
  { href: "", label: "Overview" },
  { href: "/plan", label: "Plan" },
  { href: "/workouts", label: "Workouts" },
  { href: "/nutrition", label: "Nutrition" },
  { href: "/activity", label: "Activity" },
  { href: "/body", label: "Body" },
  { href: "/reports", label: "Reports" },
  { href: "/insights", label: "Insights" },
  { href: "/settings", label: "Settings" },
];

export const useProfile = () => useLoad<FitnessProfile>("/api/v1/fitness/profile");
export const useLibrary = () => useLoad<{ exercises: Exercise[] }>("/api/v1/fitness/library");
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
