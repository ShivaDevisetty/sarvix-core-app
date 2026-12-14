/* eslint-disable @next/next/no-img-element -- small fixed brand files; no resizing needed. */

const cx = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(" ");

/** Sarvix Core logo from the V3.2 brand kit: symbol, or symbol and wordmark. */
export function Logo({ size = "md", symbolOnly = false, className }: { size?: "md" | "lg"; symbolOnly?: boolean; className?: string }) {
  const mark = size === "lg" ? 48 : 32;
  const word = size === "lg" ? 32 : 22;
  return (
    <span role="img" aria-label="Sarvix Core" className={cx("inline-flex items-center gap-2.5", className)}>
      <img src="/brand/mark.png" alt="" width={mark} height={mark} style={{ width: mark, height: mark }} className="object-contain" />
      {!symbolOnly && (
        <>
          <img src="/brand/wordmark-light.svg" alt="" style={{ height: word }} className="theme-light-only w-auto" />
          <img src="/brand/wordmark-dark.svg" alt="" style={{ height: word }} className="theme-dark-only w-auto" />
        </>
      )}
    </span>
  );
}
