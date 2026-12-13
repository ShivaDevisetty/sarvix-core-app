// Calendar events owned by another module (docs/adr/0014, 0015, 0016). Shared by
// the Calendar, which shows them read-only, and the reminder engine, which links
// their reminders back to the owning module.

export type ManagedSource =
  | "vault_review"
  | "vault_backup"
  | "id_expiry"
  | "workout"
  | "health_report"
  | "trip"
  | "trip_transport"
  | "trip_reservation"
  | "milestone"
  | "certification"
  | "bill_due"
  | "trial_end"
  | "card_due"
  | "debt_due";

export const MANAGED_MODULES = ["vault", "ids", "fitness", "travel", "journey", "cashflow"] as const;
export type ManagedModule = (typeof MANAGED_MODULES)[number];

export const MODULE_NAMES: Record<ManagedModule, { owner: string; open: string; href: string; locked: boolean }> = {
  vault: { owner: "the Vault", open: "Vault", href: "/vault", locked: true },
  ids: { owner: "My IDs", open: "My IDs", href: "/ids", locked: true },
  fitness: { owner: "Fitness", open: "Fitness", href: "/fitness", locked: false },
  travel: { owner: "Travel", open: "Travel", href: "/travel", locked: false },
  journey: { owner: "My Journey", open: "My Journey", href: "/journey", locked: false },
  cashflow: { owner: "Cashflow", open: "Cashflow", href: "/cashflow", locked: false },
};

export function managedBy(sourceType: string | null): ManagedModule | null {
  if (!sourceType) return null;
  if (sourceType === "id_expiry") return "ids";
  if (sourceType.startsWith("vault_")) return "vault";
  if (sourceType === "workout" || sourceType === "health_report") return "fitness";
  if (sourceType.startsWith("trip")) return "travel";
  if (sourceType === "milestone" || sourceType === "certification") return "journey";
  if (["bill_due", "trial_end", "card_due", "debt_due"].includes(sourceType)) return "cashflow";
  return null;
}

/** Where a managed event's reminder opens. Trip items use "tripId:itemId" as their source id. */
export function managedLink(sourceType: string, sourceId: string): string {
  switch (sourceType) {
    case "id_expiry":
      return `/ids?doc=${sourceId}`;
    case "vault_backup":
      return "/vault?view=backup";
    case "workout":
      return `/fitness/workouts?session=${sourceId}`;
    case "health_report":
      return `/fitness/reports?report=${sourceId}`;
    case "trip":
    case "trip_transport":
    case "trip_reservation":
      return `/travel/trips/${sourceId.split(":")[0]}`;
    case "milestone":
    case "certification":
      return `/journey?milestone=${sourceId}`;
    case "bill_due":
    case "trial_end":
      return `/cashflow/bills?bill=${sourceId.split(":")[0]}`;
    case "card_due":
      return `/cashflow/accounts?account=${sourceId}`;
    case "debt_due":
      return `/cashflow/debts?debt=${sourceId}`;
    default:
      return `/vault?item=${sourceId}`;
  }
}
