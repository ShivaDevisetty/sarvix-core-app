import { requireAccount } from "@/modules/auth/server/account";
import { NotesApp } from "@/modules/notes/ui/notes-app";
import { displayPrefs } from "@/modules/settings/server/prefs";

export const metadata = { title: "Notes · Sarvix Core" };

export default async function NotesPage() {
  const { settings } = await requireAccount();
  return <NotesApp prefs={displayPrefs(settings)} />;
}
