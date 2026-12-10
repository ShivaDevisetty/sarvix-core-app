"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { Alert, EmptyState, Input } from "@/components/ui";
import type { SearchHit } from "@/contract/search";
import { api, messageOf } from "@/lib/api-client";
import { type DisplayPrefs, relativeDay } from "@/lib/format";

const GROUPS: Array<{ type: SearchHit["type"]; label: string; icon: IconName }> = [
  { type: "note", label: "Notes", icon: "notes" },
  { type: "task", label: "Tasks", icon: "todo" },
  { type: "event", label: "Events", icon: "calendar" },
  { type: "file", label: "Files", icon: "file" },
  { type: "trip", label: "Trips", icon: "travel" },
  { type: "place", label: "Places", icon: "globe" },
  { type: "milestone", label: "Milestones", icon: "journey" },
  { type: "goal", label: "Goals", icon: "journey" },
  { type: "health_report", label: "Health reports", icon: "fitness" },
  { type: "exercise", label: "Exercises", icon: "fitness" },
  { type: "transaction", label: "Transactions", icon: "cashflow" },
  { type: "bill", label: "Bills", icon: "cashflow" },
];

export function SearchApp({ prefs, initialQuery }: { prefs: DisplayPrefs; initialQuery: string }) {
  const [q, setQ] = useState(initialQuery);
  const [hits, setHits] = useState<SearchHit[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) return;
    const timer = setTimeout(async () => {
      // Keep the URL shareable without a server round trip.
      const target = `?q=${encodeURIComponent(query)}`;
      if (window.location.search !== target) window.history.replaceState(null, "", `/search${target}`);
      try {
        setHits((await api<{ hits: SearchHit[] }>(`/api/v1/search?q=${encodeURIComponent(query)}`)).hits);
      } catch (e) {
        setError(messageOf(e));
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Search</h1>
      <Input type="search" autoFocus aria-label="Search notes, tasks, events and files" placeholder="Search notes, tasks, events and files" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      {hits === undefined || q.trim().length < 2 ? (
        <p className="text-sm text-muted">Type at least two characters.</p>
      ) : hits.length === 0 ? (
        <EmptyState>Nothing found for “{q.trim()}”.</EmptyState>
      ) : (
        GROUPS.map((group) => {
          const items = hits.filter((h) => h.type === group.type);
          if (!items.length) return null;
          return (
            <section key={group.type} aria-label={group.label} className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Icon name={group.icon} className="size-4" /> {group.label}
              </h2>
              <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-surface">
                {items.map((hit) => (
                  <li key={hit.id}>
                    <Link href={hit.link} className="flex items-center gap-3 p-3 hover:bg-surface-raised">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{hit.title}</span>
                        {hit.snippet && <span className="block truncate text-sm text-muted">{hit.snippet}</span>}
                      </span>
                      {hit.date && <span className="shrink-0 text-xs text-muted">{relativeDay(hit.date, prefs)}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
