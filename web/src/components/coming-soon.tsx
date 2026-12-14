export function ComingSoon({ title, phase, description }: { title: string; phase: string; description: string }) {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <div className="rounded-2xl border border-dashed border-border-strong bg-surface/60 p-6 text-sm text-muted">
        <p>{description}</p>
        <p className="mt-2">Arrives in {phase} of the roadmap.</p>
      </div>
    </div>
  );
}
