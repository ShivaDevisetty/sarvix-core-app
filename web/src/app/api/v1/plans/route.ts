import { connection } from "next/server";
import { publicPlans } from "@/modules/membership/server/membership";
import { json } from "@/server/api";
import { requireDb } from "@/server/db";

// Public: the membership preview is shown before sign-up (docs/adr/0017).
export async function GET() {
  await connection();
  return json(await publicPlans(requireDb()));
}
