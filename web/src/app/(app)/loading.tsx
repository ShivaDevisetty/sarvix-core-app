// Shown while a signed-in page loads its data, so navigation responds at once.
export default function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface-raised" />
      <div className="h-32 animate-pulse rounded-2xl bg-surface-raised" />
      <div className="h-32 animate-pulse rounded-2xl bg-surface-raised" />
    </div>
  );
}
