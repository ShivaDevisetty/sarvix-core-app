# 0019 Release pipeline, backups and restore

**Status:** Accepted (Phase 7). Waiting on accounts: Cloudflare, Neon, R2,
Apple Developer and Play Console.

## Decision

Every workflow below is written and checked with `actionlint`. Each one that
needs secrets checks for them first and ends with a "not configured yet"
notice when they are missing, instead of failing or half-running. None has a
manual bypass input. `ci.yml` stays the required check.

### TEST (`test.yml`, manual)

- Inputs: modules (`affected`, `all` or ids) and platform (web, mobile, both).
- Throwaway Postgres, all migrations, fictional data from
  `pnpm --filter web seed:test` (three accounts, for isolation checks; refuses
  anything but a local or CI database).
- Vitest with coverage, Flutter tests with coverage.
- Playwright (`web/e2e`) against `next start`, at desktop and phone sizes:
  a smoke check and a screenshot per module, account isolation, offline add
  and sync, the plan preview and the admin console's two-step requirement.
- Screenshots: a missing baseline is written and uploaded instead of failing.
  Baselines must come from the Linux runner, so commit them from the first
  run's artifact (`web/e2e/__screenshots__`); later runs compare.
- Reports go to the job summary; artifacts are kept 14 days. No production
  secret is available to this workflow.

### PROD (`prod.yml`, manual, one at a time)

1. **Gates** (before approval): the SHA is on `main`; CI and TEST passed for
   it; `scripts/release-scope.mjs` checks that every module changed since the
   last `prod-*` tag is in the approved list (a global change needs `all`) and
   that each destructive migration is both marked in its file and confirmed
   by name; gitleaks; dependency audit.
2. **Owner approval:** the `production` environment with the owner as required
   reviewer.
3. **Restore point:** an encrypted `pg_dump` to R2, checksum verified.
4. `prisma migrate deploy`.
5. `wrangler versions upload`, then `versions deploy` at 10% and 100%, with
   `scripts/ops/smoke.sh` (health, sign-in page, one signed-in API call with a
   dedicated smoke account) after each.
6. Any failure rolls back to the previous Worker version. Migrations are not
   undone automatically; the restore point is named in the summary.
7. Tag `prod-YYYYMMDD-N` and write a release summary.

### Mobile builds

- `android.yml`: APK and app bundle; signed only when the keystore secrets
  exist (otherwise debug-signed); `fastlane internal` uploads to the Play
  internal track only when the Play secret exists too.
- `ios.yml`: always an unsigned build on macOS; with App Store Connect and
  `match` secrets, `fastlane beta` uploads to TestFlight.
- Store metadata is in `mobile/*/fastlane/metadata` and the shared privacy
  texts in `store/privacy-texts.md`.

### Operations

- `backup.yml` (daily): `scripts/ops/backup.sh` dumps with `pg_dump`, encrypts
  with `age` to `BACKUP_AGE_RECIPIENT` (the unencrypted dump never touches
  disk), writes a checksum and row counts, uploads to R2. Keeps 30 daily and
  12 monthly. A failure opens an issue.
- `restore-test.yml` (weekly): restores the newest backup into a throwaway
  Postgres with `scripts/ops/restore-test.sh` (checksum, migrations count,
  row counts). A failure opens an issue; if no restore test has passed in 35
  days, an issue is opened as a reminder.
- `monitor.yml` (every 30 minutes): health check; opens an issue on failure
  and closes it on recovery.
- `security-audit.yml` (weekly): `pnpm audit`, `flutter pub outdated`
  (fails on discontinued packages), gitleaks over the full history.
- `secrets-check.yml` (manual): which secrets each part still needs, by name
  only.
- `rotate-storage-key.yml` (manual, approval): the server opens values sealed
  with `STORAGE_TOKEN_KEY` or `STORAGE_TOKEN_KEY_OLD` and seals with the new
  key; `pnpm --filter web storage:rotate` checks every token opens, then
  re-seals them all.

## Verified here

- `actionlint` on every workflow.
- Backup and restore against the local database in Docker: dump, encrypt,
  checksum, restore into a fresh database, row counts match; a changed file
  fails the checksum.
- The smoke script against a local `next start`.
- `release-scope.mjs` with unit tests and against git history.
- Playwright against a local production build (34 checks at both sizes).

## Not verified here

Real deploys, R2 uploads, store uploads and the iOS build need the accounts
and a Mac runner.
