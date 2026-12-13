import { requireApiUser } from "@/modules/auth/server/session";
import { exportAccount } from "@/modules/settings/server/settings";
import { json } from "@/server/api";
import { requireDb } from "@/server/db";

export async function GET(request: Request) {
  const user = await requireApiUser(request);
  if (user instanceof Response) return user;
  const body = await exportAccount(requireDb(), user);
  const day = body.exportedAt.slice(0, 10);
  return json(body, {
    headers: { "Content-Disposition": `attachment; filename="sarvix-account-${day}.json"` },
  });
}
