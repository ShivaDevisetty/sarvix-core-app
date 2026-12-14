"use client";

import Link from "next/link";
import type { TravelOverview } from "@/contract/travel";
import { Button, EmptyState } from "@/components/ui";
import { ErrorNote, PageHead, fmtDate, todayLocal, useLoad } from "@/modules/life/ui/kit";
import { TripList } from "./overview";
import { countryName } from "./shared";

export function TravelHistoryView() {
  const { data, error } = useLoad<TravelOverview>("/api/v1/travel/overview");
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const visits = data.places.flatMap((p) => p.visits.map((v) => ({ place: p, ...v }))).sort((a, b) => b.start.localeCompare(a.start));
  const years = [...new Set(data.past.map((t) => t.startDate.slice(0, 4)))].sort().reverse();
  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="Travel history"
        actions={
          <Link href="/travel">
            <Button variant="secondary">Back</Button>
          </Link>
        }
      />
      {years.length === 0 && <EmptyState>No past trips yet.</EmptyState>}
      {years.map((y) => (
        <section key={y} className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{y}</h2>
          <TripList trips={data.past.filter((t) => t.startDate.startsWith(y))} today={todayLocal()} />
        </section>
      ))}
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Visits by place</h2>
        {visits.length === 0 ? (
          <EmptyState>No visits recorded.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th>When</th>
                <th>Place</th>
                <th>Country</th>
              </tr>
            </thead>
            <tbody>
              {visits.map((v, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="py-1">
                    {fmtDate(v.start)}
                    {v.end && v.end !== v.start ? ` – ${fmtDate(v.end)}` : ""}
                  </td>
                  <td>
                    {v.tripId ? (
                      <Link className="font-medium text-primary hover:underline" href={`/travel/trips/${v.tripId}`}>
                        {v.place.name}
                      </Link>
                    ) : (
                      v.place.name
                    )}
                  </td>
                  <td>{countryName(v.place.country)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
