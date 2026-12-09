import { StorageProvider } from "@/contract/files";
import { getAuth } from "@/modules/auth/server/auth";
import { appUrl, handleCallback } from "@/modules/storage/server/connection";
import { callbackPage } from "@/modules/storage/server/pages";
import { requireDb } from "@/server/db";

// The provider redirects here after the person signs in and agrees.
export async function GET(request: Request, context: { params: Promise<{ provider: string }> }) {
  const parsed = StorageProvider.safeParse((await context.params).provider);
  if (!parsed.success || parsed.data === "dev") return new Response("Not found", { status: 404 });
  const session = await getAuth()
    .api.getSession({ headers: request.headers })
    .catch(() => null);
  const outcome = await handleCallback(requireDb(), parsed.data, new URL(request.url).searchParams, session?.user.id ?? null, request);
  if (outcome.kind === "connected" && session) return Response.redirect(`${appUrl(request)}/files?storage=connected`, 303);
  return callbackPage(outcome, appUrl(request));
}
