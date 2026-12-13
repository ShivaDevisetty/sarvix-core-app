import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { z } from "@/contract/zod";
import { LocalDate } from "@/contract/common";
import { markReviewed } from "@/modules/vault/server/vault";

export const POST = authedRoute<{ id: string }>(async ({ request, user, db, params }) =>
  markReviewed(db, user.id, params.id, parseWith(z.object({ today: LocalDate }).strict(), await readJson(request)).today),
);
