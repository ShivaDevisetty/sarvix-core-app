# 0012 Reminder engine, notifications and push

**Status:** Accepted (chosen by the owner at the start of Phase 2: cron every
minute, push built with keys added later, server-readable productivity data).

## Decision

One reminder engine serves every module. Notes, tasks and events (and later
bills, ID expiry, trips) write rows to a `reminders` table; a scheduled job
turns due rows into notifications and push messages.

- **Rows, not timers.** Each source has at most one row per offset
  (`@@unique([sourceType, sourceId, offsetMinutes])`). Saving a note, task or
  event recomputes its rows (`syncReminders`). Reminders in the past are not
  scheduled. A snooze is a separate row with offset `-1`.
- **Cron every minute.** Cloudflare Cron Triggers call `scheduled()` in
  `web/worker.ts`, which POSTs to `/api/internal/notifications/run` with
  `Authorization: Bearer CRON_SECRET`. Locally, `pnpm --filter web cron:dev`
  does the same. Reminders fire within about a minute of their time.
- **No double firing.** A run claims due rows with
  `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`, setting
  `status = 'firing'`, so overlapping runs never take the same row. A row left
  in `firing` for 5 minutes (a crashed run) is retried.
- **After firing**, a repeating event moves to its next occurrence; other
  rows are deleted. Every fired reminder creates a `Notification` row, so the
  notification center is complete even when push fails or is off.
- **Time zones.** Times are stored as local date, local `HH:MM` and the owner's
  IANA zone, plus a UTC instant for querying. Repeating events keep their
  wall-clock time across daylight-saving changes. All-day reminders fire at
  09:00 local time.
- **Quiet hours and the push switch** suppress push only; the notification is
  still created.
- **Repeating tasks** roll forward when completed: a new task is created with
  the next due date and the subtasks copied unchecked.

## Push

- **Web push without a payload.** The server signs an ES256 VAPID JWT with
  WebCrypto (no `web-push` package, which needs Node crypto) and sends an empty
  push. The service worker (`public/sw.js`) then fetches the latest unread
  notifications with the user's cookie and shows them. Nothing about the
  reminder travels through the browser vendor's push service, so payload
  encryption is not needed.
- **Mobile push through FCM HTTP v1.** An RS256 service-account JWT is
  exchanged for an OAuth token (cached until near expiry). The message carries
  the title and body.
- Endpoints answering 404 or 410, or failing 10 times, are removed.
- Without keys (`VAPID_*`, `FCM_SERVICE_ACCOUNT`), push is simply skipped and
  the web page says push is not set up. Generate VAPID keys with
  `pnpm --filter web push:keys`.

## Data protection

Notes, tasks and events are readable by the server (unlike the Vault,
[ADR 0008](0008-encryption-boundaries.md)): search, reminders and Home all need
the text. They are protected by account isolation
([ADR 0003](0003-account-data-isolation.md)) and database encryption at rest.

## Not in this phase

- Firebase client set-up in the Flutter app (registering the device token):
  it needs the Firebase project files, which do not exist yet. The server side
  is ready; until then mobile users see reminders in the app's notification
  center.
- Editing a single occurrence of a repeating event ("this event only");
  changes apply to the whole series.
- Natural-language input, holiday calendars, note folders, locked notes,
  attachments (Phase 3), bulk task actions in the UI (the API has them),
  calendar import and Google or Apple sync (Phase 7).

## Costs

- One Worker invocation a minute, about 43,000 a month: inside the free plan's
  daily request allowance.
- A minute's granularity: a reminder at 10:00:30 fires at about 10:01.
