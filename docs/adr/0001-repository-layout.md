# 0001 Repository layout and tooling

**Status:** Accepted

## Decision

One repository, pnpm workspace:

| Path | Contents |
|---|---|
| `web/` | Next.js 16 app: UI, API route handlers (`src/app/api/v1`), Prisma schema and migrations |
| `mobile/` | Flutter app |
| `contract/` | Generated `openapi.json` and shared test vectors both platforms run |
| `design/tokens.json` | Design tokens; `pnpm tokens` generates `web/src/app/tokens.css` and `mobile/lib/theme/tokens.g.dart` |
| `modules.json` | Module registry read by CI (ADR 0010) |
| `scripts/` | Pipeline and generator scripts (Node, no dependencies) |
| `docs/` | Roadmap, capability checklist, these records |

Feature code goes in `web/src/modules/<id>/` and `mobile/lib/modules/<id>/`,
using the ids in `modules.json`, so CI can map changes to modules.

## Dependency overrides

- `@prisma/config>effect` is pinned to 3.22.6 because Prisma 7.10.1 pins
  `effect` 3.20.0, which has a high-severity advisory (GHSA-7589-6fvf-x4pw).
  Remove it once a Prisma release ships a patched `effect`.

## Flutter version

CI pins Flutter 3.50.2. From Flutter 3.47 the Material widgets live in the
`material_ui` package; import `package:material_ui/material_ui.dart`, not
`package:flutter/material.dart`.

## Notes for this development machine

- Windows Application Control blocks the newest `rolldown` native binary
  (1.4.0). The root `package.json` pins Vite's `rolldown` to 1.2.19 through
  `pnpm.overrides`. Remove the override once the newer binary is allowed.
- OpenNext's Cloudflare build needs symlinks and does not run on plain Windows.
  Run `pnpm --filter web cf:build` in WSL, Docker or CI.
- Local Postgres runs from `docker-compose.yml` on port 55432 on Docker's
  default bridge network.
