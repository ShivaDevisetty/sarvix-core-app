import type { AttachmentRef } from "@/modules/vault/items";

/** Shown after unlocking (browse key). No full numbers. */
export type DocBrowse = {
  holder?: string;
  member?: string;
  authority?: string;
  numberHint?: string;
  info: Record<string, string>;
};

/** Shown only with the view password (secret key). */
export type DocSecret = {
  number?: string;
  secrets: Record<string, string>;
  custom: { label: string; value: string; secret: boolean }[];
  notes?: string;
  attachments: AttachmentRef[];
};

export const emptyDocSecret = (): DocSecret => ({ secrets: {}, custom: [], attachments: [] });

export const lastFour = (n?: string) => {
  const clean = n?.replace(/[\s-]/g, "") ?? "";
  return clean.length >= 4 ? `•••• ${clean.slice(-4)}` : undefined;
};

export type ExpiryState = "lifetime" | "none" | "expired" | "expiring" | "valid";

export function expiryState(doc: { lifetime: boolean; expiryDate: string | null }, warningDays: number, today: string): ExpiryState {
  if (doc.lifetime) return "lifetime";
  if (!doc.expiryDate) return "none";
  if (doc.expiryDate < today) return "expired";
  return daysBetween(today, doc.expiryDate) <= warningDays ? "expiring" : "valid";
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
