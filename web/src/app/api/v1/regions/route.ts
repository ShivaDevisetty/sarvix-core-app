import { REGIONS, RegionsResponse } from "@/contract/regions";

// Static reference data; safe to cache.
export function GET() {
  return Response.json(RegionsResponse.parse({ regions: REGIONS }), {
    headers: { "Cache-Control": "public, max-age=86400" },
  });
}
