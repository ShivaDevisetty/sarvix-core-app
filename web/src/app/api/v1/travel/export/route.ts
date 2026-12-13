import { authedRoute } from "@/modules/auth/server/route";
import { TRAVEL } from "@/modules/travel/server/travel";
import { type Collection, listRecords } from "@/server/records";

export const GET = authedRoute(async ({ user, db }) => {
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString() };
  for (const [key, c] of Object.entries(TRAVEL)) out[key] = await listRecords(db, c as unknown as Collection, user.id, { limit: 5000 });
  return new Response(JSON.stringify(out, null, 2), { headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="sarvix-travel.json"', "cache-control": "no-store" } });
});
