import { authedRoute } from "@/modules/auth/server/route";
import { reminderDraft } from "@/modules/cashflow/server/planning";

export const POST = authedRoute<{ id: string }>(async ({ user, db, params }) =>
  reminderDraft(db, user.id, params.id),
);
