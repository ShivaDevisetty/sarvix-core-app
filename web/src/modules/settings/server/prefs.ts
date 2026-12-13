import "server-only";
import type { MeResponse } from "@/contract/me";
import type { DisplayPrefs } from "@/lib/format";

export const displayPrefs = (settings: MeResponse["settings"]): DisplayPrefs => ({
  locale: settings.locale,
  timeZone: settings.timeZone,
  dateFormat: settings.dateFormat,
  timeFormat: settings.timeFormat,
  weekStart: settings.weekStart,
});
