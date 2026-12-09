import { authedRoute } from "@/modules/auth/server/route";
import { parseMapLink } from "@/modules/travel/logic";
import { HttpError } from "@/server/api";

/** Reads coordinates and a name from a Google or Apple Maps link; nothing is fetched. */
export const GET = authedRoute(async ({ url }) => {
  const link = url.searchParams.get("url");
  if (!link || link.length > 2000) throw new HttpError(400, "validation_failed", "url: Required");
  return parseMapLink(link);
});
