import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-6">
      <Link href="/" className="text-xl font-semibold">
        Sarvix Core
      </Link>
      {children}
    </main>
  );
}
