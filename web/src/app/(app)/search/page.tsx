import { requireAccount } from "@/modules/auth/server/account";
import { SearchApp } from "@/modules/search/ui/search-app";
import { displayPrefs } from "@/modules/settings/server/prefs";

export const metadata = { title: "Search · Sarvix Core" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const [{ settings }, { q }] = await Promise.all([requireAccount(), searchParams]);
  return <SearchApp prefs={displayPrefs(settings)} initialQuery={q ?? ""} />;
}
