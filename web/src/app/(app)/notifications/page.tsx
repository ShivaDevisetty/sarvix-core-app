import { requireAccount } from "@/modules/auth/server/account";
import { NotificationsApp } from "@/modules/notifications/ui/notifications-app";
import { displayPrefs } from "@/modules/settings/server/prefs";

export const metadata = { title: "Notifications · Sarvix Core" };

export default async function NotificationsPage() {
  const { settings } = await requireAccount();
  return (
    <NotificationsApp
      prefs={displayPrefs(settings)}
      settings={{ pushEnabled: settings.pushEnabled, quietHoursStart: settings.quietHoursStart, quietHoursEnd: settings.quietHoursEnd }}
    />
  );
}
