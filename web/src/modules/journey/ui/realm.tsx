"use client";

import { useMemo } from "react";
import type { JourneyPrefs, Landmark } from "@/contract/journey";
import { REALM, REALM_SVG } from "../realm.g";

type Palette = "dawn" | "day" | "twilight";

/** Dawn before 9, day until 5 pm, twilight after; or the person's choice. */
export function paletteFor(appearance: JourneyPrefs["appearance"], hour = new Date().getHours()): Palette {
  if (appearance !== "auto") return appearance;
  return hour >= 5 && hour < 9 ? "dawn" : hour >= 9 && hour < 17 ? "day" : "twilight";
}

/** Swaps the day colours for a palette's in one pass, so replaced colours are never replaced again. */
export function themedRealm(palette: Palette): string {
  const map = (REALM.palettes as Record<string, Record<string, string>>)[palette] ?? {};
  const keys = Object.keys(map);
  if (!keys.length) return REALM_SVG;
  const re = new RegExp(keys.join("|"), "gi");
  return REALM_SVG.replace(re, (hex) => map[hex.toLowerCase()] ?? hex);
}

/**
 * The Living Realm: an original illustrated island. Each landmark is a button
 * that lists its milestones; the count badges keep it readable without colour.
 */
export function Realm({ counts, appearance, selected, onSelect }: { counts: Partial<Record<Landmark, number>>; appearance: JourneyPrefs["appearance"]; selected: Landmark | null; onSelect: (l: Landmark) => void }) {
  const palette = paletteFor(appearance);
  const svg = useMemo(() => themedRealm(palette), [palette]);
  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-border" style={{ aspectRatio: `${REALM.width} / ${REALM.height}` }}>
      {/* Our own static illustration from contract/realm.svg; no user content. */}
      <div className="absolute inset-0 [&>svg]:h-full [&>svg]:w-full" aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />
      {REALM.landmarks.map((l) => {
        const id = l.id as Landmark;
        const n = counts[id] ?? 0;
        return (
          <button
            key={l.id}
            onClick={() => onSelect(id)}
            aria-pressed={selected === id}
            aria-label={`${l.name}: ${n} ${n === 1 ? "milestone" : "milestones"}. ${l.text}`}
            className="group absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-primary"
            style={{ left: `${(l.x / REALM.width) * 100}%`, top: `${(l.y / REALM.height) * 100}%`, width: `${((l.r * 2) / REALM.width) * 100}%`, aspectRatio: "1" }}
          >
            <span className={`absolute -bottom-1 flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pr-0.5 pl-2 text-xs font-medium shadow ${selected === id ? "bg-primary text-on-primary" : "bg-surface-raised text-text"}`}>
              {l.name}
              <span className="min-w-5 rounded-full bg-surface px-1.5 text-center tabular-nums text-text">{n}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
