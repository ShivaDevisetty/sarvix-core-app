import { requireAccount } from "@/modules/auth/server/account";
import { HomeView } from "@/modules/home/ui/home-view";
import { displayPrefs } from "@/modules/settings/server/prefs";

export const metadata = { title: "Home · Sarvix Core" };

export default async function HomePage() {
  const { user, settings } = await requireAccount();
  return <HomeView firstName={user.name.split(" ")[0] ?? ""} prefs={displayPrefs(settings)} timeZone={settings.timeZone} locale={settings.locale} />;
}
