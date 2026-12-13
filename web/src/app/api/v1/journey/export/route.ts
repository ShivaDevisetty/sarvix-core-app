import { authedRoute } from "@/modules/auth/server/route";
import { exportJourney } from "@/modules/journey/server/journey";

export const GET = authedRoute(async ({ user, db }) =>
  new Response(JSON.stringify(await exportJourney(db, user.id), null, 2), { headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="sarvix-journey.json"', "cache-control": "no-store" } }),
);
