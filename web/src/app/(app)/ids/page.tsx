import { requireAccount } from "@/modules/auth/server/account";
import { IdsApp } from "@/modules/ids/ui/ids-app";

export const metadata = { title: "My IDs · Sarvix Core" };

export default async function IdsPage({ searchParams }: { searchParams: Promise<{ doc?: string }> }) {
  await requireAccount();
  const { doc } = await searchParams;
  return <IdsApp initialDoc={doc} />;
}
