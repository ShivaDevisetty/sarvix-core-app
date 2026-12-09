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
`life:data:check` to confirm they match. Travel budgets stay in their own
currencies until Cashflow arrives; see
[ADR 0016](docs/adr/0016-travel-map-and-budgets.md).

## Deployment

Nothing deploys automatically. Production releases will go through a manually approved workflow (Phase 7, [ADR 0002](docs/adr/0002-hosting-and-environments.md)).
