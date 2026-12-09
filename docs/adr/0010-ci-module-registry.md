# 0010 Module registry and validation-only CI

**Status:** Accepted

## Decision

`modules.json` lists every module with:
- its source paths
- the modules it depends on
- its platforms

`scripts/detect-modules.mjs` maps changed files to modules for each CI run:

| Change | What runs |
|---|---|
| Only docs | Application jobs are skipped |
| A global file (lockfile, configs, `modules.json`) | Everything |
| A file no module owns | Everything (fail closed) |
| Otherwise | The changed modules plus every module that depends on them, transitively |
| Manual run with extra modules | Those are added; nothing required can be removed |

`scripts/check-registry.mjs` fails CI when a source file belongs to no module,
so the registry cannot fall behind the code.

`.github/workflows/ci.yml` runs:

- **Always:**
  - registry check and its tests
  - design-token freshness
  - destructive-migration check (`scripts/check-migrations.mjs`, overridable
    only with an explicit `-- sarvix: destructive-approved` line)
  - gitleaks secret scan
- **When web is affected:**
  - lint, typecheck, unit tests
  - API contract freshness
  - Prisma validate, migrate and drift check against a throwaway Postgres
  - Next.js build
  - Cloudflare Workers build with a bundle size report
- **When mobile is affected:** `dart format`, `flutter analyze`, `flutter test`.
- **Unless docs only:** `pnpm audit` for high and critical advisories.
- **Finally:** `CI result`, the single job to mark as a required status check.

CI has read-only permissions and no deployment secrets.

## Follow-ups

- Pin third-party actions to commit SHAs instead of version tags (spec: Pinned
  GitHub Actions).
- Add Playwright and axe-core once there are screens (Phase 1).
- TEST and PROD workflows arrive in Phase 7.
