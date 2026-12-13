# sarvix-core-app

Sarvix Core: personal finances, plans, records and goals in one private app, on web (Next.js) and mobile (Flutter).

- Plan: [docs/ROADMAP.md](docs/ROADMAP.md)
- Requirements checklist: [docs/CAPABILITIES.md](docs/CAPABILITIES.md)
- Architecture decisions: [docs/adr](docs/adr/README.md)

## Layout

| Path | What |
|---|---|
| `web/` | Next.js app and API (`/api/v1`), Prisma schema and migrations, Cloudflare Workers config |
| `mobile/` | Flutter app ([setup](mobile/README.md)) |
| `contract/` | Generated OpenAPI contract and test vectors shared by both platforms |
| `design/tokens.json` | Design tokens for both platforms |
| `modules.json` | Module registry used by CI |
| `scripts/` | Generators and CI helper scripts |

## Getting started (web)

Requires Node 22 or later, pnpm 9 and Docker.

```sh
pnpm install
docker compose up -d db              # Postgres on localhost:55432
cp web/.env.example web/.env
pnpm --filter web db:deploy          # apply migrations
pnpm --filter web dev                # http://localhost:3000
```

Set `BETTER_AUTH_SECRET` in `web/.env` (the file shows how to generate one).

Check: <http://localhost:3000/api/v1/health> returns `"database":"ok"`.

To try the app, open <http://localhost:3000>, create an account, then copy
the confirmation link from the dev server's output (lines starting with
`[dev-mailer]`). No email is sent until `RESEND_API_KEY` is set.

The web tests use the local database: run `docker compose up -d db` and
`db:deploy` first. Without `DATABASE_URL` the database tests are skipped.

## Everyday commands

| Command | Does |
|---|---|
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | Web checks plus pipeline script tests |
| `pnpm --filter web db:migrate` | Create a migration after editing `web/prisma/schema.prisma` |
| `pnpm --filter web contract` | Regenerate `contract/openapi.json` after changing `web/src/contract` |
| `pnpm tokens` | Regenerate CSS and Dart tokens after editing `design/tokens.json` |
| `pnpm modules:check` | Confirm every source file belongs to a module in `modules.json` |
| `pnpm --filter web cf:build` | Cloudflare Workers build (Linux, WSL or CI only) |
| `pnpm --filter web cron:dev` | Run the reminder engine every minute against the dev server |
| `pnpm --filter web push:keys` | Generate VAPID keys for web push |
| `pnpm --filter web seed:test` | Fictional sample accounts for TEST and Playwright (needs `SEED_PASSWORD`; local or CI database only) |
| `pnpm --filter web e2e` | Playwright against `next start` (or `E2E_BASE_URL`); needs the same `SEED_PASSWORD` |
| `pnpm --filter web storage:rotate` | Re-seal stored provider tokens after changing `STORAGE_TOKEN_KEY` (`--check` only reads) |

Reminders only fire while something calls the reminder engine: in production a
Cloudflare Cron Trigger does it every minute; locally run `cron:dev` next to
`dev`. Push needs `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`
(web) or `FCM_SERVICE_ACCOUNT` (mobile); without them reminders still appear in
the notification center. See [ADR 0012](docs/adr/0012-reminders-and-notifications.md).

My Files stores documents in the person's own Google Drive or OneDrive. Each
provider appears once its OAuth client is set (`GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`);
production also needs `STORAGE_TOKEN_KEY`. Locally, `STORAGE_DEV_PROVIDER=1`
(on in `.env.example`) offers "Development storage", which keeps files in the
dev database. See [ADR 0013](docs/adr/0013-my-files-and-storage.md).

The Vault and My IDs encrypt everything on the device; the server never sees
passwords, ID numbers or keys. Attachments need storage connected as above. ID
scanning on the web uses Tesseract.js files that `predev` and `prebuild` copy
into `web/public/ocr` (not committed). Passkey quick unlock needs a browser
with the WebAuthn PRF extension. The design still needs an external security
review before release; see [ADR 0014](docs/adr/0014-vault-and-my-ids.md).

Fitness food search uses Open Food Facts (no key) and USDA FoodData Central,
which is skipped until `USDA_API_KEY` is set (a free key from
api.data.gov). Set `OFF_CONTACT` to the operator's contact address: Open Food
Facts asks apps to identify themselves, and only this address and the search
words are sent, never anything about a user. Health sync reads Apple Health
and Health Connect on the phone only; see
[ADR 0015](docs/adr/0015-fitness-data-and-health-sync.md). The Travel world
map and the My Journey realm are built from files in `contract/`; run
`pnpm --filter web life:data` after changing their generator and
`life:data:check` to confirm they match. Trip expenses in other currencies
are converted with Cashflow's rates; see
[ADR 0016](docs/adr/0016-travel-map-and-budgets.md).

Cashflow and Wealth keep every amount as integer minor units and convert with
a stored rate; see [ADR 0020](docs/adr/0020-cashflow-ledger-and-rates.md) and
[ADR 0021](docs/adr/0021-wealth-net-worth.md). Exchange rates come once a day
from the ECB through Frankfurter (no key). The request carries nothing about
any user. People can add their own rates for currencies the ECB does not
publish.

| Variable | Does |
|---|---|
| `FX_PROVIDER` | `frankfurter` (default) fetches daily ECB rates; `off` turns fetching off, leaving manual rates only |
| `FX_URL` | The rates feed, by default `https://api.frankfurter.dev/v1/latest` |

Offline use, calendar sync and phone entry points are described in
[ADR 0006](docs/adr/0006-offline-and-sync.md) and
[ADR 0018](docs/adr/0018-calendar-sync-and-entry-points.md). Google Calendar
sync uses the same `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as My Files;
add the scopes `calendar.calendarlist.readonly`, `calendar.events` and
`calendar.app.created` to the OAuth consent screen and the redirect URI
`<site>/api/v1/calendars/google/callback`. Apple and other phone calendars sync
on the phone and need no server setup.

Membership and the admin console are described in
[ADR 0017](docs/adr/0017-membership-and-admin.md):

| Variable | Does |
|---|---|
| `ADMIN_EMAILS` | Comma-separated addresses that become admins on their first visit to `/admin` (they still need two-step verification) |
| `BILLING_ENABLED` | Must be `1` before an admin can turn checkout on. Leave unset: there is no payment provider yet |

## Deployment

Nothing deploys automatically. Releases go through manual workflows in
`.github/workflows` ([ADR 0019](docs/adr/0019-release-pipeline-and-backups.md)):
TEST, then PROD with owner approval. Until the accounts exist, each workflow
ends with a "not configured yet" notice; run **Secrets check** to see what is
missing.

### Free test site

A hosted copy on Vercel Hobby and Neon Free, for trying the app with made-up
data: see [docs/TEST-SITE.md](docs/TEST-SITE.md). It is separate from the
production release below.

### Production environment

In GitHub › Settings › Environments, create `production` and add yourself as
a required reviewer. PROD and Rotate storage key wait for that approval.

### Release secrets

Repository secrets (Settings › Secrets and variables › Actions):

| Secret | Used by |
|---|---|
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | PROD (Workers deploy), R2 endpoint |
| `PROD_DATABASE_URL` | PROD (migrations), Backup, Rotate storage key |
| `SMOKE_EMAIL`, `SMOKE_PASSWORD` | PROD smoke tests: a dedicated account with no real data |
| `BACKUP_AGE_RECIPIENT` | Backup and PROD restore point: the `age` public key |
| `BACKUP_AGE_KEY` | Restore test: the matching `age` private key. Keep an offline copy too |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Backup, restore test, PROD restore point |
| `STORAGE_TOKEN_KEY`, `STORAGE_TOKEN_KEY_OLD` | Rotate storage key |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Android signing |
| `PLAY_SERVICE_ACCOUNT_JSON` | Play internal track upload |
| `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_P8`, `MATCH_GIT_URL`, `MATCH_PASSWORD` | iOS signing and TestFlight |

Repository variable: `PROD_URL` (PROD smoke tests and Monitor).

Worker secrets (`wrangler secret put`) are listed in `web/wrangler.jsonc`;
Phase 7 adds `ADMIN_EMAILS` and, during a key rotation,
`STORAGE_TOKEN_KEY_OLD`.

### Backups

Create an `age` key pair (`age-keygen`), store the public key as
`BACKUP_AGE_RECIPIENT` and the private key as `BACKUP_AGE_KEY`, and keep a copy
of the private key offline: without it no backup can be restored. Backup runs
daily; Restore test runs weekly and opens an issue if it fails or hasn't
passed for 35 days.
