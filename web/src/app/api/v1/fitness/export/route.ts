import { authedRoute } from "@/modules/auth/server/route";
import { DATA_TYPES, type DataType, FITNESS, exportCsv, exportFitness } from "@/modules/fitness/server/fitness";
import { HttpError } from "@/server/api";

/** JSON of the chosen types (?types=workouts,body), or CSV of one collection (?csv=body). */
export const GET = authedRoute(async ({ url, user, db }) => {
  const csv = url.searchParams.get("csv");
  if (csv) {
    if (!(csv in FITNESS)) throw new HttpError(400, "invalid_type", "Unknown collection");
    return new Response(await exportCsv(db, user.id, csv as keyof typeof FITNESS), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="sarvix-fitness-${csv}.csv"`, "cache-control": "no-store" },
    });
  }
  const types = (url.searchParams.get("types") ?? Object.keys(DATA_TYPES).join(",")).split(",").filter((t): t is DataType => t in DATA_TYPES);
  return new Response(JSON.stringify(await exportFitness(db, user.id, types), null, 2), {
    headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="sarvix-fitness.json"', "cache-control": "no-store" },
  });
});
