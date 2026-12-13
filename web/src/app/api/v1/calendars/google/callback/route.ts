import { getAuth } from "@/modules/auth/server/auth";
import { finishGoogleConnect, syncGoogle } from "@/modules/calendar/server/google";
import { appUrl } from "@/modules/storage/server/connection";
import { requireDb } from "@/server/db";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Google redirects here after the person signs in and agrees.
export async function GET(request: Request) {
  const db = requireDb();
  const origin = appUrl(request);
  const session = await getAuth()
    .api.getSession({ headers: request.headers })
    .catch(() => null);
  const userId = session?.user.id ?? null;
  const error = await finishGoogleConnect(db, new URL(request.url).searchParams, userId, origin);
  if (!error && userId) {
    await syncGoogle(db, userId).catch(() => undefined);
    return Response.redirect(`${origin}/calendar?google=connected`, 303);
  }
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google Calendar · Sarvix Core</title>
<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5"><h1>Google Calendar</h1><p>${escape(error ?? "Something went wrong.")}</p><p><a href="${escape(origin)}/calendar">Back to the Calendar</a></p></body>`;
  return new Response(html, { status: 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
