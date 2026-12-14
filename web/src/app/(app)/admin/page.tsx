import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui";
import { requireAccount } from "@/modules/auth/server/account";
import { requireAdmin } from "@/modules/admin/server/admin";
import { AdminConsole } from "@/modules/admin/ui/admin-console";
import { HttpError } from "@/server/api";
import { requireDb } from "@/server/db";

export const metadata = { title: "Admin · Sarvix Core" };

export default async function AdminPage() {
  const { user } = await requireAccount();
  try {
    await requireAdmin(requireDb(), user);
  } catch (error) {
    if (error instanceof HttpError && error.code === "admin_2fa_required") {
      return (
        <div className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
          <Alert tone="error">
            Turn on two-step verification in{" "}
            <Link href="/settings/security" className="font-medium text-primary hover:underline">
              Settings › Security
            </Link>{" "}
            to use the admin console.
          </Alert>
        </div>
      );
    }
    notFound();
  }
  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="text-sm text-muted">Accounts, plans and settings. What people keep in Sarvix isn&apos;t visible here.</p>
      </header>
      <AdminConsole />
    </div>
  );
}
