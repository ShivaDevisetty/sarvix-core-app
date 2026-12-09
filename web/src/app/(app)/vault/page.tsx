import { requireAccount } from "@/modules/auth/server/account";
import { VaultApp } from "@/modules/vault/ui/vault-app";

export const metadata = { title: "Vault · Sarvix Core" };

export default async function VaultPage({ searchParams }: { searchParams: Promise<{ item?: string; view?: string }> }) {
  await requireAccount();
  const { item, view } = await searchParams;
  return <VaultApp initialItem={item} initialPanel={view} />;
}
