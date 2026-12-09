import Link from "next/link";

export default function Welcome() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 p-6">
      <div className="flex flex-col gap-3">
        <p className="text-sm font-medium text-primary">Sarvix Core</p>
        <h1 className="text-4xl font-semibold tracking-tight">Your life admin, in one private place.</h1>
        <p className="text-muted">
          Money, plans, notes, documents and goals, organised around you. Your data belongs to your account only.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link href="/auth/sign-up" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 font-medium text-on-primary">
          Create an account
        </Link>
        <Link href="/auth/sign-in" className="inline-flex min-h-11 items-center rounded-lg border border-border px-5 font-medium">
          Sign in
        </Link>
      </div>
    </main>
  );
}
