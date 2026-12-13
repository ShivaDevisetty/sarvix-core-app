import { requireApiUser } from "@/modules/auth/server/session";
import { getMe } from "@/modules/settings/server/settings";
import { json } from "@/server/api";
import { requireDb } from "@/server/db";

export async function GET(request: Request) {
  const user = await requireApiUser(request);
  if (user instanceof Response) return user;
  return json(await getMe(requireDb(), user));
}
