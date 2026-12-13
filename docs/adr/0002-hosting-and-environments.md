# 0002 Hosting and environments

**Status:** Accepted. Replaces the workbook's Vercel Hobby.

## Decision

- Web app and API run on **Cloudflare Workers** through the OpenNext adapter
  (`web/wrangler.jsonc`, `web/open-next.config.ts`).
- Data lives in **Neon PostgreSQL**. Prisma uses Neon's serverless driver for
  `*.neon.tech` hosts and the `pg` driver for local and CI databases
  (`web/src/server/db.ts`).
- Encrypted `pg_dump` backups go to **Cloudflare R2** (Phase 7).
- Reminder processing uses Workers Cron Triggers (Phase 2), because GitHub
  scheduled workflows can start late.

## Environments

The spec allows no permanent DEV or QA deployment and no automatic production
deploy on push:

1. **Local:** `docker compose up -d db`, `pnpm --filter web dev`.
2. **Disposable test:** GitHub Actions runners with a throwaway Postgres and
   fictional data (`.github/workflows/ci.yml`).
3. **Production:** one Worker (`sarvix-core`, `workers_dev` off), deployed only
   by a manually triggered, owner-approved PROD workflow (Phase 7).

## Free test site (optional, added 2026-12-13)

A hosted copy for trying the app, at no cost and with made-up data only. It is
not a fourth environment in the release process and production does not change.
Steps are in [TEST-SITE.md](../TEST-SITE.md).

- **Vercel Hobby** hosts the app. Its terms allow personal, non-commercial use
  only, so it must never serve customers.
- **Neon Free** holds the data: 1 GB and 100 compute hours a month. A call every
  minute would keep the database awake and use about 180 hours, so
  `CRON_INTERVAL_MINUTES=15` lets it sleep (about 60 hours, plus use of the site).
- **A small Cloudflare Worker** (`web/test-cron`) calls the reminder job every
  15 minutes, because Vercel Hobby runs scheduled jobs once a day at most.
- Deploys are started by hand: Git deployments are off in `web/vercel.json`.
- Vercel pauses the app between visits, which breaks open database connections.
  There the app uses the `pg` driver with Vercel's `attachDatabasePool`, which
  closes idle connections before a pause.
- The site runs with `APP_ENV=production`, so it has the same protections.

## Consequences

- **Neon's free plan does not cover production** with reminders every minute:
  about 180 compute hours a month, roughly $19 at the 2026-12 price.

- **Workers Paid (about $5 a month) is needed early.**
  - On 2026-12-09 the Phase 0 bundle measured 2,804 KiB gzipped against the
    free plan's 3,072 KiB limit, before any features exist.
  - With Phase 1 (Better Auth, account screens) it measured 3,933 KiB
    gzipped, over the free limit. Deploying now requires the paid plan.
  - scrypt password hashing (Phase 1) will not fit the free plan's 10 ms CPU limit.
  - Update 2026-12-13: Cloudflare now limits only the uncompressed size, to
    64 MiB on both plans. The Phase 4 build is 24.3 MiB, so the CPU limit is
    the remaining reason for the paid plan.
- Secrets are set with `wrangler secret put` and GitHub environment secrets;
  none are committed. `.env.example` and `.dev.vars.example` document names only.
