import { requireAccount } from "@/modules/auth/server/account";
import { FilesApp } from "@/modules/files/ui/files-app";

export const metadata = { title: "My Files · Sarvix Core" };

export default async function FilesPage({ searchParams }: { searchParams: Promise<{ file?: string }> }) {
  await requireAccount();
  const { file } = await searchParams;
  return <FilesApp initialFileId={file} />;
}
