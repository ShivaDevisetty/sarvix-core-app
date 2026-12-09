import type { ExpiryState } from "../types";

export const STATE_CHIP: Record<ExpiryState, { label: string; className: string }> = {
  lifetime: { label: "No expiry", className: "bg-surface-raised text-muted" },
  none: { label: "No date", className: "bg-surface-raised text-muted" },
  valid: { label: "Valid", className: "bg-success/10 text-success" },
  expiring: { label: "Expiring soon", className: "bg-orange-400/15 text-orange-600" },
  expired: { label: "Expired", className: "bg-danger/10 text-danger" },
};
