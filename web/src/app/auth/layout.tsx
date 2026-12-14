import Link from "next/link";
import { Logo } from "@/components/logo";

/** A page that needs more room (the plans) marks itself with data-wide. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 p-5 py-10 has-[[data-wide]]:max-w-4xl">
      <Link href="/" className="self-center">
        <Logo size="lg" />
      </Link>
      {children}
    </main>
  );
}
