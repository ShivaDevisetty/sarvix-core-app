import { requireAccount } from "@/modules/auth/server/account";
import { NotesApp } from "@/modules/notes/ui/notes-app";
import { displayPrefs } from "@/modules/settings/server/prefs";

export const metadata = { title: "Notes · Sarvix Core" };

export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ settings }, { id }] = await Promise.all([requireAccount(), params]);
  return <NotesApp prefs={displayPrefs(settings)} initialId={id} />;
}
