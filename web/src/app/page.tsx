export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-semibold">Sarvix Core</h1>
      <p className="text-muted">
        Foundations are in place. Sign-in, onboarding and the app shell arrive in Phase 1.
      </p>
      <a
        className="w-fit rounded-lg bg-primary px-4 py-2 text-on-primary"
        href="/api/v1/health"
      >
        Check service health
      </a>
    </main>
  );
}
