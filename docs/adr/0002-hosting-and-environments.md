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

## Consequences

- **Workers Paid (about $5 a month) is needed early.**
  - On 2026-12-09 the Phase 0 bundle measured 2,804 KiB gzipped against the
    free plan's 3,072 KiB limit, before any features exist.
  - With Phase 1 (Better Auth, account screens) it measured 3,933 KiB
    gzipped, over the free limit. Deploying now requires the paid plan.
  - scrypt password hashing (Phase 1) will not fit the free plan's 10 ms CPU limit.
  - The paid plan raises the size limit to 10 MiB.
- Secrets are set with `wrangler secret put` and GitHub environment secrets;
  none are committed. `.env.example` and `.dev.vars.example` document names only.
