import { authedRoute } from "@/modules/auth/server/route";
import { previewImport } from "@/modules/cashflow/server/reports";
import { readJson } from "@/server/api";

// Parses only: nothing is stored until the import is committed.
export const POST = authedRoute(async ({ request }) => {
  const body = await readJson(request);
  return previewImport(body);
});
