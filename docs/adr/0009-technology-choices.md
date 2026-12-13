# 0009 Technologies the workbook left open

**Status:** Proposed. In use for now; each needs the owner's sign-off.

| Need | Choice | Why |
|---|---|---|
| Flutter state management | Riverpod | Compile-safe, testable with overrides (see `mobile/test/app_test.dart`) |
| Mobile offline database | Drift + SQLCipher | Typed SQL, migrations, encryption at rest |
| Flutter API client | OpenAPI Generator `dart-dio` | Generated from `contract/openapi.json` (ADR 0005) |
| Password key derivation | Argon2id | Current OWASP recommendation for password hashing |
| Mobile push | Firebase Cloud Messaging | Free; reaches iOS through APNs |
| Transactional email | Resend (or Amazon SES) | Free tier covers early use |
| TOTP | Better Auth `twoFactor` plugin | Built in; see ADR 0011 |
| Mobile maps | flutter_map | Same OpenStreetMap tiles as Leaflet on web |
| Mobile OCR | Google ML Kit (on device) | No image leaves the phone |
| Health data | `health` plugin | One API over HealthKit and Health Connect |
| Food data | Open Food Facts | Free, open data |
| Crash reporting | Sentry | Web and Flutter SDKs, free tier |

Versions installed in Phase 0:
- **Web:** Next.js 16.5, React 19.3, Prisma 7.10, Zod 4, Tailwind 4.3, Vitest 5.
- **Hosting tools:** @opennextjs/cloudflare 1.20 and Wrangler 4.
