# 0005 API contract

**Status:** Accepted

## Decision

- Request and response shapes are Zod schemas in `web/src/contract/`, registered
  in `registry.ts`. Route handlers validate with the same schemas.
- `pnpm --filter web contract` writes `contract/openapi.json`. CI fails if the
  committed file is out of date.
- All routes live under `/api/v1`. Breaking changes need a new version, because
  installed mobile apps keep calling the old one (spec: Backward-Compatible
  Backend Releases).
- Flutter currently has a hand-written client for the one endpoint
  (`mobile/lib/api/`). When Phase 1 adds real endpoints, CI will generate the
  Dart client from `openapi.json` with OpenAPI Generator's `dart-dio` target,
  and the hand-written code will be removed.
