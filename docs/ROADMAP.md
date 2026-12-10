# Sarvix Core roadmap

Source: `SARVIX_CORE_Project_Planning.xlsx`, Sheet1 (requirements), Sheet2 (stack), Sheet3 (icon and logo sources), Sheet4 (agent skills and tooling), Sheet5 (security tooling), Sheet6 (target countries).

The full list of 2,122 capabilities, as a checklist per module, is in [CAPABILITIES.md](CAPABILITIES.md).

## Decisions

| Decision | Choice |
|---|---|
| Starting point | Fresh build in this repository. Any earlier Sarvix app is reference only. |
| Platforms | Next.js web app and Flutter mobile app built together, module by module. |
| Hosting | Cloudflare Workers, replacing the workbook's Vercel Hobby. |
| Database | Neon PostgreSQL through Prisma, as the workbook specifies. |
| Backups | GPG-encrypted `pg_dump` files stored in Cloudflare R2. |
| User files | The customer's own Google Drive or OneDrive. Sarvix stores references only. |

Spec wording such as "retain existing", "legacy" or "migrate" (for example server-sealed Vault records, Cloudflare R2/S3 "legacy storage", the "existing 90-day warning period") describes the older app. In a fresh build these become "build new"; they are listed in the checklist so nothing is dropped silently.

## Scope

| # | Module | Capabilities | Phase |
|---|---|---|---|
| 13 | Application screens, onboarding and navigation | 303 + missing text | 1 |
| 11 | Settings | 318 + missing text | 1, then grows every phase |
| 12 | GitHub Actions CI/CD | 273 + missing text | 0, completed in 7 |
| 3 | Notes | 21 | 2 |
| 1 | To-Do | 27 | 2 |
| 2 | Calendar | 24 | 2 |
| 8 | My Files | 80 | 3 |
| 4 | Cashflow and Wealth | 257 | 4 |
| 10 | Vault | 273 + missing text | 5 |
| 9 | My IDs | 119 | 5 |
| 5 | Fitness | 224 | 6 |
| 7 | Travel | 133 | 6 |
| 6 | My Journey | 70 | 6 |

Target countries: India (primary), United States (secondary), Philippines, UAE, Indonesia, United Kingdom, Brazil, Malaysia, Canada, Australia, Mexico, Saudi Arabia, Vietnam, South Africa, Singapore.

## Technologies

"Spec" means the workbook names it. "Proposed" fills a gap the requirements need but the workbook leaves open; each proposed item is confirmed in Phase 0.

| Layer | Technology | Source |
|---|---|---|
| Web UI | Next.js (App Router), React, TypeScript, Tailwind CSS, Framer Motion, Lottie-web | Spec |
| Web install and offline | PWA manifest and service worker | Spec |
| Mobile | Flutter / Dart: `http`, `app_links`, `url_launcher`, `quick_actions`, `shared_preferences`, `flutter_animate`, `fl_chart`, `flutter_svg`, `lottie` | Spec |
| Mobile state management | Riverpod | Proposed |
| Mobile offline database | Drift on SQLite, encrypted with SQLCipher | Proposed |
| Mobile secure storage, app lock | `flutter_secure_storage`, `local_auth` | Spec |
| Backend API | Next.js route handlers, Zod validation | Spec |
| API contract for Flutter | OpenAPI generated from Zod schemas, with a generated Dart client | Proposed |
| Authentication | Better Auth (email and password, sessions, TOTP, bearer tokens for Flutter), passkeys (WebAuthn) later | Replaces the spec's NextAuth and bcryptjs; see [ADR 0011](adr/0011-authentication.md) |
| Database | Neon PostgreSQL, Prisma with Neon's serverless driver | Spec |
| Hosting adapter | OpenNext for Cloudflare Workers | Decision |
| File storage | Google Drive REST API; OneDrive through Microsoft Graph | Drive spec; Graph proposed |
| Vault and ID encryption | Web Crypto AES-256-GCM, WebAuthn PRF | Spec |
| Password key derivation | Argon2id (WASM on web, native on Flutter) | Proposed; spec says only "approved key derivation" |
| Breach check | Have I Been Pwned password range API | Spec |
| Web push | `web-push` with VAPID keys | Spec |
| Mobile push | Firebase Cloud Messaging (Android, and iOS through APNs) | Proposed |
| Transactional email | Resend or Amazon SES | Proposed |
| SMS one-time codes | Deferred until phone sign-in is approved; MSG91 or Twilio | Proposed |
| Maps | Leaflet and `world-countries` on web; `flutter_map` on mobile | Web spec; mobile proposed |
| Currency rates | Frankfurter (ECB reference rates) | Spec |
| Scanning and OCR | Tesseract.js (English), `heic-to`; Google ML Kit on mobile | Web spec; mobile proposed |
| Natural-language dates | chrono-node | Spec |
| Health data | `health` Flutter plugin over Apple HealthKit and Android Health Connect | Proposed; platforms spec |
| Food data and barcodes | Open Food Facts API, `mobile_scanner` | Proposed |
| Calendar sync | Google Calendar API; Apple Calendar through EventKit on device | Proposed; feature spec |
| Home-screen widgets | `home_widget` with native WidgetKit (Swift) and Glance (Kotlin) | Proposed |
| Membership payments | Not built until pricing is approved; then App Store and Play billing on mobile, Razorpay or Stripe on web | Proposed |
| Design assets | Solar icons through Iconify (six styles), Metropolis font, Fluent and Noto emoji | Spec |
| Web utilities | clsx, fflate | Spec |
| Testing | Playwright, axe-core, Flutter test, Knip | Spec |
| Security tooling | gitleaks, npm audit, `dart pub outdated`, OWASP ASVS and MASVS checklists, CSP | Spec |

Frankfurter's ECB data covers about 30 currencies. AED, SAR and VND from the country list need manual rates or a second rate source.

## Infrastructure

The spec rules out permanent DEV or QA deployments and automatic production deploys on push. There are three environments:
- **Local development.**
- **Disposable test environments** inside GitHub Actions runners, with a throwaway PostgreSQL database and synthetic data.
- **One production environment**, released only by a manually triggered, owner-approved pipeline.

| Component | Service | Notes |
|---|---|---|
| Source control | GitHub, protected `main`, `feat/<module>` branches, required status checks | Spec |
| CI/CD | GitHub Actions: validation-only CI, TEST, PROD, scheduled operational workflows | Spec |
| iOS builds | GitHub macOS runners | Billed at 10x Linux minutes on private repos |
| Web and API hosting | Cloudflare Workers | Free plan allows commercial use. Its 10 ms CPU limit cannot run password hashing (scrypt), so Workers Paid (about $5 a month) is needed once sign-in exists |
| Static assets, SSL, DNS | Cloudflare | Free |
| Database | Neon PostgreSQL; a Neon branch as the restore point before each production migration | Spec |
| Backups | Daily `pg_dump`, GPG-encrypted, uploaded to R2 by a scheduled workflow; regular restore tests | Spec; R2 chosen as the destination |
| Reminder processing | Cloudflare Workers Cron Triggers | GitHub schedules can run late, so reminders do not use them |
| Monitoring, audits, key rotation | GitHub scheduled workflows | Spec |
| Crash and error reporting | Sentry for web and Flutter | Proposed addition to the spec's error log |
| Push | Firebase project, Apple push key | Proposed |
| Email | Sending domain with SPF and DKIM | Proposed |
| Secrets | GitHub environment secrets scoped to production jobs; Cloudflare Worker secrets | Spec |
| Domain | Web app domain, also used for universal and app links and passkeys | Needed, not named |

Accounts and approvals to arrange early, since several take time:
- **Google Cloud project.** OAuth consent for Drive and Calendar. Using the `drive.file` scope avoids Google's paid restricted-scope security assessment.
- **Microsoft Entra app registration** for OneDrive.
- **Apple Developer Program.** Needed for HealthKit, push, passkey associated domains and the App Store.
- **Google Play Console.** Needed for the Health Connect declaration and Play releases.
- **Firebase, the email provider, Neon and Cloudflare.**
- **Android signing keystore and iOS certificates**, stored as protected CI secrets.

## Cost

These figures are approximate and must be checked against current pricing in Phase 0.

| Category | Items |
|---|---|
| Free, open source | All frameworks and libraries above. Solar icons require attribution (CC BY 4.0). |
| Free tier, enough for development | Cloudflare Workers, R2 (10 GB), SSL; Neon free database; GitHub private repo and about 2,000 Actions minutes a month; Firebase Cloud Messaging; Resend (about 3,000 emails a month); Frankfurter; Open Food Facts; Have I Been Pwned password API; Google and Microsoft APIs within quota |
| Paid, needed for release | Apple Developer Program (about $99 a year), Google Play (about $25 once), domain (about $10–15 a year), Cloudflare Workers Paid (about $5 a month) once sign-in exists |
| Paid, later | Larger Neon plan as data grows; SMS per message; store commission (15–30%) and payment gateway fees; external security review of Vault |
| Licence checks | Flaticon packs (attribution or paid plan); Clearbit logo service (believed discontinued); logo.dev terms |

## Repository layout

| Path | Contents |
|---|---|
| `web/` | Next.js app (UI and API route handlers) and `prisma/` schema and migrations |
| `mobile/` | Flutter app |
| `modules.json` | Central module registry: source paths, APIs, database models, test suites, platforms and dependencies. CI reads it. |
| `.github/workflows/` | Reusable CI, TEST and PROD workflows, plus operational workflows |
| `docs/` | This roadmap, the capability checklist, architecture decision records, security notes |

## Phases

Each phase delivers web, Flutter, API and tests for its modules. Sizes are relative (S, M, L, XL); there are no dates because team size is not set.

### Phase 0: Foundations (M)

- Repository skeleton, lint, typecheck and test tooling for both platforms.
- Cloudflare Workers deployment through OpenNext, with Prisma connected to Neon. Check that the built app fits the Worker size limit.
- Validation-only CI: typecheck, lint, `flutter analyze`, unit tests, gitleaks, npm audit, Prisma schema check. The module registry and path-based change detection exist from the start.
- Shared API contract: Zod schemas are the source of truth, with a generated OpenAPI document and Dart client.
- Design system on both platforms: tokens, Metropolis typography, Solar icon registry with six styles, and light, dark and system themes.
- Architecture decision records for the choices that are expensive to change later:
  - the offline and sync model
  - per-account data isolation
  - money handling: integer minor units and currency precision
  - attachment references into Drive and OneDrive
  - encryption boundaries for Vault and My IDs
  - sign-off on every "Proposed" technology

**Exit:** placeholder web and Flutter apps, with no features yet, build, test and deploy through CI.

### Phase 1: Accounts, onboarding and app shell (L)

- Sign-up, sign-in, email verification, forgot, reset and change password, sessions and device list, rate limiting.
- Flutter session tokens in secure storage; app lock with PIN or biometrics.
- Startup routing, welcome screens, onboarding (profile, country, currency, formats, theme).
- Responsive shell with the five tabs (Home, Notes, Cashflow, Vault, Menu) and the Menu module launcher.
- Settings core: appearance, region and format, app behavior, account data export and deletion.
- At the end of this phase: TOTP, recovery codes, account passkeys, and the Look Around demo with sample data.

**Suggested cut:** phone sign-up, SMS codes, startup animations and launcher icon choices wait until later.

**Status (first delivery):**
- Done on web and Flutter: sign-up with email confirmation, sign-in, two-step sign-in (TOTP and backup codes), forgot password, rate limits, breached-password check, invite-only registration, startup routing, welcome, onboarding, the five-tab shell and Menu launcher, region and appearance settings.
- Web only so far: password change, two-step setup, device list and sign-out elsewhere, data export, account deletion.
- Still to do: app lock on mobile, account passkeys, the Look Around demo, "app behavior" settings, in-app email links (deep links) on mobile.

### Phase 2: Productivity core and reminders (L)

- Notes, To-Do and Calendar.
- Calendar's central reminder engine, which every later module uses for reminders.
- Notification center, web push and mobile push, notification preferences and quiet hours.
- Home dashboard v1 (daily overview, quick actions) and global search v1.

**Suggested cut:** smart suggestions, natural-language input and calendar import wait; Google and Apple two-way sync is Phase 7.

**Status (first delivery):**
- Done on web: Notes (Markdown, checklists, colours, tags, pin, archive, recently deleted, duplicate, Markdown download), To-Do (My Day, Inbox, Today, Upcoming, Overdue, subtasks, priorities, repeating tasks, recently deleted), Calendar (month, week, day and agenda views, several calendars, repeating events, reminders), the reminder engine on a one-minute cron, the notification center with snooze, web push, quiet hours, Home dashboard and global search.
- Done on Flutter: Notes, To-Do with task details and subtasks, calendar agenda with new events, notification center, Home dashboard and search.
- Built but waiting for keys: web push (VAPID keys) and mobile push (Firebase project). See [ADR 0012](adr/0012-reminders-and-notifications.md).
- Still to do: the Firebase client in the Flutter app, editing events on mobile, editing one occurrence of a repeating event, reminders and repeat settings for tasks on mobile.

### Phase 3: Storage and My Files (M)

- Google Drive connection first, then OneDrive, with the rule that the provider is chosen once and cannot be switched.
- Stable file references that survive renames and moves.
- Upload validation, read-only viewers, deduplication and trash.
- A shared attachment component (one camera icon and one attachment icon) that every later module reuses.

**Suggested cut:** viewers for Office formats, video and ZIP wait; PDF and image viewers come first.

**Status (first delivery):**
- Done on web: choosing Google Drive or OneDrive once (sign-in with a confirm step when the browser is not signed in to Sarvix), direct chunked uploads with server verification, folders, search and filters, Recent, Hidden, Trash with 30-day purge, duplicate detection and a duplicates view, rename, move and copy, viewers for PDF, images, text, CSV, audio and video, file search in global search, and the shared attachment component in Notes and To-Do.
- Done on Flutter: connecting storage (through the system browser), browsing folders, uploads from the camera and the file picker, image, PDF and text viewers, Trash, and attachments in notes and tasks.
- Built but waiting for keys: Google and Microsoft OAuth clients. Until then the development provider (`STORAGE_DEV_PROVIDER=1`) stands in locally. See [ADR 0013](adr/0013-my-files-and-storage.md).
- Still to do: attachments on calendar events (the API supports them), moving and copying files on mobile, Office and HEIC previews, files over 250 MB, and Phase 2 and 3 data in the account export.

### Phase 4: Cashflow and Wealth (XL, three releases)

- **4a, financial engine:**
  - countries, currencies and accounts
  - the 12-type Add Transaction form, categories and tags
  - transfers, including international transfers and money in transit
  - exchange rates, search, Quick Expense
- **4b, planning:**
  - budgets and planning
  - bills and subscriptions
  - debt and shared money: interest methods, amortization, split-to-debt
- **4c, reporting:**
  - insights and reports, CSV statement import and reconciliation, exports
  - Wealth: net worth, assets, snapshots

A shared calculation test suite (rounding, currency precision, no double counting) runs against web and Flutter, because the spec requires identical results on every platform.

**Suggested cut:** single country and single currency ship first (India), with multi-country switched on in 4c. Receipt scanning, what-if scenarios and exchange-rate targets come later.

**Status (first delivery, all of 4a to 4c at once, [ADR 0020](adr/0020-cashflow-ledger-and-rates.md) and [ADR 0021](adr/0021-wealth-net-worth.md)):**
- **Decided by the owner:** multi-currency in one workspace (each account in its own currency, one reporting currency), with ECB daily rates from Frankfurter plus manual rates. The suggested single-currency cut was not needed.
- **Done on web:**
  - **Cashflow:** accounts with computed balances; categories, tags and recipients; all 12 transaction types in one form; transfers, international transfers and money in transit; refunds and splits to debts; search, filters and bulk edit; Quick Expense with favourites and a keypad; privacy mode.
  - **Rates:** the daily Frankfurter fetch, manual rates, a rate per entry, and rate history.
  - **Planning:** budgets with carry forward and moves; funds and pay schedules; safe to spend; a 3-month forecast; "can I afford it"; bills and subscriptions with skip, move and partial payment; debts with five interest methods, schedules, payoff plans and reminder drafts; Calendar events and notifications.
  - **Reporting:** insights, saved reports, CSV import with review and duplicate detection, reconciliation, and CSV, Excel and printable exports.
  - **Wealth:** net worth, liquid net worth, assets with valuations, liabilities, monthly snapshots, goals that can become My Journey milestones, and export.
  - **Elsewhere:** the Home money panel; transactions and bills in search; receipts through My Files; converted trip budgets and "Add to Cashflow" in Travel.
- **Done on Flutter:**
  - the Cashflow tab: overview, transactions with search, all 12 types, Quick Expense, accounts, budgets with "can I afford it", bills, debts with schedules, insights and settings;
  - Wealth with assets and valuations;
  - `sarvix://expense/new` from a shortcut, the widget, the Quick Settings tile and an iOS App Intent;
  - offline reading and adding, with money never merged automatically.
- **Web only for now:** CSV import and reconciliation, the report builder, Excel and PDF export, editing budgets and bills, and rate management.
- **Later:** receipt scanning, what-if scenarios, exchange-rate targets, bank connections, and tax calculation.

### Phase 5: Vault and My IDs (XL)

- **Vault:**
  - client-side encryption with separate master and view passwords
  - recovery key and recovery kit
  - password history and password generator
  - security center, breach check, auto-lock
  - encrypted attachments and encrypted backups
  - imports from other password managers
- **My IDs:** country templates, masking and reveal behind authentication, expiry reminders through Calendar, encrypted attachments, optional OCR.
- **External security review** before release. The spec says zero-knowledge must not be advertised until it is independently validated.

**Status (first delivery, [ADR 0014](adr/0014-vault-and-my-ids.md)):**
- Done on web: Vault setup with master and view passwords, recovery kit and new recovery keys, unlock with lockout, passkey quick unlock (WebAuthn PRF), 16 item categories, collections, tags, favourites, archive and trash, review dates in the Calendar, password history, generator, security check (weak, reused, breached, no two-step, old), encrypted attachments, encrypted backups and restore, imports from Bitwarden, 1Password, KeePass, browsers and CSV, activity history and settings. My IDs: dashboard, 13 document types with templates for 15 countries, masking and reveal, renewals with history, related documents, expiry events and reminders, encrypted attachments, ID scanning (Tesseract.js, MRZ parser), masked or full CSV export.
- Done on Flutter: Vault setup, unlock, PIN and biometric quick unlock, items with reveal and copy, editor and generator, settings; My IDs list, details, editor with renewal and on-device scanning (ML Kit); screenshot blocking and lock when hidden; Calendar shows managed events read-only.
- Still needed before release: the **external security review**. Imports and attachment viewing stay on the web for now.

### Phase 6: Life modules (XL, three independent tracks)

- **Fitness:** planner, workout tracking, nutrition, body progress, health reports, then HealthKit and Health Connect on mobile.
- **Travel:** world map, trips, itinerary, checklists, budget through Cashflow, links to My IDs and My Files.
- **My Journey:** timeline, milestones, goals, the illustrated realm map, links to other modules.

The three tracks do not depend on each other and can run in parallel.

**Status (first delivery, [ADR 0015](adr/0015-fitness-data-and-health-sync.md) and [ADR 0016](adr/0016-travel-map-and-budgets.md)):**
- **Done on web:**
  - **Fitness:** overview with chosen tiles; weekly planner with routines, rest days, moving and swapping; a library of about 150 exercises plus your own; the active workout with previous numbers, rest and workout timers, and pause; workout history; nutrition by meal with targets, diet periods, water, food search across your foods, Open Food Facts and USDA, barcode scanning, quick add, recipes, saved meals, copying a meal or day, and meal planning; activity days; body entries with measurements and progress photos; blood, DEXA and other reports with markers, trends and due dates; insights with personal records, training volume and trends; reports; settings; export and delete.
  - **Travel:** world map with visited, planned and wishlist countries and pins; places with map links; trips with destinations, itinerary, transport, reservations, checklists from templates, budget and expenses per currency with budget alerts, and links to My IDs documents and My Files; completing a trip; travel history; Calendar events.
  - **My Journey:** the Living Realm with seven landmarks and dawn, day and twilight palettes; a timeline with chapters and filters; milestones of 17 kinds with certification expiry reminders; goals with steps that become To-Do tasks; skills; annual reviews; documents as attachments.
  - **Shared:** Home fitness tile, global search, Calendar managed events, and per-module export.
- **Done on Flutter:**
  - **Fitness:** today's summary, the active workout with timers and adding exercises, food logging by search, barcode or quick add, water, body entries with BMI, and read-only health sync from Apple Health and Health Connect (choose types, sync, disconnect or delete synced data).
  - **Travel:** the same world map with Recenter; places, including a place shared from a maps app; trips with budget, expenses and checklists; completing a trip.
  - **My Journey:** the Realm, timeline, milestones and goals with steps that become tasks.
- **Done with Cashflow (Phase 4):** currency conversion for trip budgets and linking expenses to Cashflow. Settling up group splits inside Travel is still to come.
- **Later:**
  - offline use (Phase 7);
  - background health refresh;
  - direct wearable connections;
  - Google Maps as an alternative map.
- **Web only for now (not yet in the app):**
  - Fitness planning, health reports and insights;
  - Travel itinerary and booking editing;
  - My Journey chapters, skills and annual reviews.
- **Before store release:** the HealthKit capability in Xcode and the store health-data declarations.

### Phase 7: Offline, integrations, membership and release (L)

- **Offline:** encrypted local storage and sync queues across all modules. The design is fixed in Phase 0, built module by module, and hardened here.
- **Phone entry points:** home-screen and lock-screen widgets, app shortcuts, back-tap and quick-settings entry points.
- **Calendar sync:** Google and Apple Calendar two-way sync.
- **Membership:** plans, entitlements and the admin console. Checkout stays disabled until pricing is approved, as the spec requires.
- **Release pipeline:** the full TEST and PROD pipelines:
  - manual trigger and owner approval
  - release-scope check
  - backup before migration
  - staged promotion and smoke tests
- **Builds and operations:** Android and iOS builds, store submission, scheduled backups and restore tests.

**Status (first delivery, [ADR 0006](adr/0006-offline-and-sync.md), [0017](adr/0017-membership-and-admin.md), [0018](adr/0018-calendar-sync-and-entry-points.md) and [0019](adr/0019-release-pipeline-and-backups.md)):**
- **Done:**
  - Offline reading and editing on web and phone: encrypted local store, outbox with idempotent replay, conflict choices, per-module change counters, pre-warming, Vault offline unlock, the Sync and offline screen, and a service worker for pages on the web.
  - Google Calendar two-way sync on the server; Apple and other phone calendars on the phone.
  - Links, app shortcuts, home-screen widgets, the Android Quick Settings tile and iOS App Intents.
  - Plans and entitlements (failing closed), the plan preview, Settings › Membership on web and phone, and the `/admin` console.
  - TEST, PROD, Android, iOS, backup, restore test, monitor, security audit, secrets check and key rotation workflows; seed data, Playwright and fastlane metadata.
- **Waiting on accounts:** real deploys, R2 backups, Play and TestFlight uploads (Cloudflare, Neon, R2, Play Console, Apple Developer).
- **Waiting on a decision:** pricing and a billing provider; checkout stays off.
- **Needs a Mac:** the iOS widget extension target and an iOS build check.
- **Done with Phase 4:** Cashflow and Wealth offline rules (creates carry device ids; money is never merged automatically).
- **Playwright baselines:** commit the screenshots from the first TEST run (they must come from the Linux runner).

## Why this order

- **Calendar first:** it is the single reminder layer for To-Do, Cashflow, My IDs, Vault, Fitness, Travel and My Journey, so it comes before all of them.
- **My Files next:** it is the attachment layer for Cashflow, Fitness, Travel, My Journey, My IDs and Vault, so storage comes before those.
- **Cashflow before Travel and Wealth:** both read Cashflow data, and Travel also reads My IDs.
- **Settings grows with the app:** it is extended in every phase rather than built once.

## Open issues

1. **Missing source text.** Vault, Settings, CI/CD and Screens each reach Excel's 32,767-character cell limit and stop mid-sentence. Settings, CI/CD and Screens also begin with a `#NAME?` cell, so their opening sections are lost. The full text is needed from the original author. The gaps are marked in [CAPABILITIES.md](CAPABILITIES.md).
2. **Scope.** 2,122 capabilities, with web and mobile built in parallel, is a multi-year effort for a small team. The suggested cuts above need agreeing before each phase starts.
3. **Proposed technologies.** Every "Proposed" row in the Technologies table needs sign-off in Phase 0.
4. **Workers limits.** The free plan's 10 ms CPU limit and Worker size limit must be measured against the real build; Workers Paid is expected once sign-in exists.
5. **Sensitive data.** Financial, health and identity data across 15 countries brings legal obligations, for example India's DPDP Act, US state privacy laws and UK GDPR. This needs legal review, not only engineering.
6. **OCR languages.** Tesseract with English data only will not cover the non-English target countries.
7. **Exchange-rate coverage.** ECB rates do not include every target currency (see Technologies).
