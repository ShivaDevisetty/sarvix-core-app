import "server-only";
import type { CallbackOutcome } from "./connection";
import { driverFor } from "./connection";

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * The small page shown after a provider sign-in when the browser has no
 * Sarvix session (usually a phone's browser opened by the app).
 */
export function callbackPage(outcome: CallbackOutcome, appUrl: string) {
  let title: string;
  let body: string;
  switch (outcome.kind) {
    case "connected":
      title = "Storage connected";
      body = `<p>Your storage is connected. Return to the Sarvix app, or <a href="${escape(appUrl)}/files">open My Files</a>.</p>`;
      break;
    case "confirm":
      title = `Connect ${driverFor(outcome.provider).label}?`;
      body = `<p>Store the files of Sarvix account <strong>${escape(outcome.sarvixEmail)}</strong> in the ${escape(driverFor(outcome.provider).label)} of <strong>${escape(outcome.providerEmail)}</strong>?</p>
<p class="muted">Only continue if you started this from your own Sarvix app. Your storage cannot be switched later.</p>
<form method="post" action="${escape(appUrl)}/api/v1/storage/callback/confirm">
<input type="hidden" name="state" value="${escape(outcome.state)}">
<button type="submit">Connect</button>
</form>`;
      break;
    case "error":
      title = "Storage not connected";
      body = `<p>${escape(outcome.message)}</p>`;
      break;
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · Sarvix Core</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1.25rem;line-height:1.5;color:#1f2933}
h1{font-size:1.4rem}.muted{color:#616e7c;font-size:.9rem}button{font:inherit;padding:.6rem 1.4rem;border:0;border-radius:.6rem;background:#2563eb;color:#fff;cursor:pointer}
@media (prefers-color-scheme:dark){body{background:#111827;color:#e5e7eb}.muted{color:#9ca3af}a{color:#93c5fd}}</style></head>
<body><h1>${escape(title)}</h1>${body}</body></html>`;
  return new Response(html, {
    status: outcome.kind === "error" ? 400 : 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
    },
  });
}
