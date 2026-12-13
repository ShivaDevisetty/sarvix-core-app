import { requireAccount } from "@/modules/auth/server/account";
import { CalendarApp } from "@/modules/calendar/ui/calendar-app";
import { displayPrefs } from "@/modules/settings/server/prefs";

export const metadata = { title: "Calendar · Sarvix Core" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ date?: string; event?: string }> }) {
  const [{ settings }, params] = await Promise.all([requireAccount(), searchParams]);
  const date = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : undefined;
  return <CalendarApp prefs={displayPrefs(settings)} initialDate={date} initialEventId={params.event} />;
}
