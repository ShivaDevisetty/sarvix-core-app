import { authedRoute } from "@/modules/auth/server/route";
import { LocalDate } from "@/contract/common";
import { overview } from "@/modules/fitness/server/fitness";
import { parseWith } from "@/server/api";

export const GET = authedRoute(async ({ url, user, db }) => {
  const date = url.searchParams.get("date");
  return overview(db, user.id, date ? parseWith(LocalDate, date) : undefined);
});
