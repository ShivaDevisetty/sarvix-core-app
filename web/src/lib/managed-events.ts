// Calendar events owned by another module (docs/adr/0014). Shared by the
// Calendar, which shows them read-only, and the reminder engine, which links
// their reminders back to the owning module.

export type ManagedSource = "vault_review" | "vault_backup" | "id_expiry";

export const managedBy = (sourceType: string | null): "vault" | "ids" | null =>
  sourceType === "id_expiry" ? "ids" : sourceType?.startsWith("vault_") ? "vault" : null;

/** Where a managed event's reminder opens. The module asks for its own unlock. */
export function managedLink(sourceType: string, sourceId: string): string {
  if (sourceType === "id_expiry") return `/ids?doc=${sourceId}`;
  if (sourceType === "vault_backup") return "/vault?view=backup";
  return `/vault?item=${sourceId}`;
}
