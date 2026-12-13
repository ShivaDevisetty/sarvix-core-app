import { connection } from "next/server";
import { HealthResponse } from "@/contract/health";
import { API_VERSION } from "@/contract/version";
import { getDb } from "@/server/db";

export async function GET() {
  await connection(); // always run per request, never prerender

  let database: HealthResponse["database"] = "not_configured";
  const db = getDb();
  if (db) {
    try {
      await db.$queryRaw`SELECT 1`;
      database = "ok";
    } catch {
      database = "unavailable";
    }
  }

  const body = HealthResponse.parse({
    status: database === "unavailable" ? "degraded" : "ok",
    version: API_VERSION,
    time: new Date().toISOString(),
    database,
  });

  return Response.json(body, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
