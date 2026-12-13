"use client";

import { SubNav } from "@/modules/life/ui/kit";
import { FITNESS_NAV } from "./shared";

export function FitnessNav() {
  return <SubNav base="/fitness" items={FITNESS_NAV} />;
}
