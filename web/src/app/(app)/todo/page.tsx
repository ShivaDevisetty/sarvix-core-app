import { requireAccount } from "@/modules/auth/server/account";
import { displayPrefs } from "@/modules/settings/server/prefs";
import { TodoApp } from "@/modules/todo/ui/todo-app";

export const metadata = { title: "To-Do · Sarvix Core" };

export default async function TodoPage({ searchParams }: { searchParams: Promise<{ task?: string }> }) {
  const [{ settings }, { task }] = await Promise.all([requireAccount(), searchParams]);
  return <TodoApp prefs={displayPrefs(settings)} initialTaskId={task} />;
}
