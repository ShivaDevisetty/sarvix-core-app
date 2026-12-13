import { appUrl, confirmCallback } from "@/modules/storage/server/connection";
import { callbackPage } from "@/modules/storage/server/pages";
import { isTrustedWrite } from "@/server/api";
import { requireDb } from "@/server/db";

// The confirmation form on the callback page posts here.
export async function POST(request: Request) {
  if (!isTrustedWrite(request)) return new Response("Forbidden", { status: 403 });
  const form = await request.formData().catch(() => null);
  const state = String(form?.get("state") ?? "");
  return callbackPage(await confirmCallback(requireDb(), state), appUrl(request));
}
