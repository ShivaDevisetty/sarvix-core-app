# 0015 Fitness data, health sync and food providers

**Status:** Accepted (chosen by the owner at the start of Phase 6: food data
from both Open Food Facts and USDA FoodData Central; read-only Apple Health and
Health Connect on the phone).

## What is stored, and where

Fitness data is ordinary account data, kept per account like everything else
([ADR 0003](0003-account-data-isolation.md)). It is **not** encrypted with the
Vault keys ([ADR 0008](0008-encryption-boundaries.md)). The server has to read
it to compute insights, put planned workouts and report due dates in Calendar,
and send reminders.

Trade-off: an operator with database access can read Fitness data. This
includes blood and DEXA report markers. Putting reports under the Vault keys
is a possible follow-up. It would cost the server-side marker trends and due
date reminders for those reports.

Rules that apply regardless:

- Health values never go to analytics and never appear in logs. Errors log
  the route and status, not the body.
- Every Fitness collection can be exported (`/api/v1/fitness/export`, CSV or
  JSON) and deleted. Deleting the account removes all of it (cascade).
- Disconnecting a phone keeps what it already synced. "Disconnect and delete
  data" also removes every row that phone sent.

## Health sync (phone only)

- **Platforms:** Apple Health (HealthKit) on iOS and Health Connect on
  Android, through the `health` Flutter package.
- **Read only.** Sarvix asks only for read permissions and writes nothing
  back.
- **Watches and rings:** Apple Watch, Fitbit, Pixel Watch, Samsung, Oura,
  WHOOP, Garmin and similar devices arrive through those two stores. None is
  connected directly. Direct connections are a follow-up.
- **Types:** steps, distance, active and resting energy, exercise minutes and
  workouts, heart rate, resting heart rate, HRV, sleep (with stages), blood
  oxygen, respiratory rate, weight and body fat.
  - The person picks which types to share. Only those are requested and
    read.
- **On the phone:** it aggregates readings per day and sends one row per day
  and per source to `POST /api/v1/fitness/health/sync`, with body entries and
  workouts.
  - Sleep counts for the day it ends on.
  - Workouts carry the store's id (`externalId`), so a re-sync updates them
    and never creates duplicates.
- **Device id:** each phone has a random id kept in secure storage. It lets
  the server tell two phones apart in the connection list. It identifies
  nothing else.
- **When it syncs:** the last 30 days when the person taps sync. The last 7
  days when Fitness opens, if that phone is connected and the last sync is
  over an hour old. Background refresh is a follow-up.

### Several sources for one day

`ActivityDay` and `BodyEntry` keep one row per day per source (`manual`,
`apple_health`, `health_connect`). When rows are read they are merged field by
field (`mergeDay`):

- a manual value wins;
- then the source the person ranks first (`sourcePriority`, editable in
  Settings).

Values from different sources are never added together, so steps are not
counted twice. The shared vectors (`contract/test-vectors/fitness.json`) check
the merge.

## Food providers

Both providers sit behind one `FoodSource` interface
(`web/src/modules/fitness/server/food-sources.ts`):

| Provider | Licence | Key | Used for |
|---|---|---|---|
| Open Food Facts | ODbL (database), credited on every result | none | search, barcodes |
| USDA FoodData Central | public domain | `USDA_API_KEY` (skipped when unset) | search, branded barcodes |

- **Search order:**
  1. the person's own foods;
  2. foods already cached from a provider;
  3. live provider results, only when the first two give fewer than 15.
  - The providers are asked in parallel and the order is the person's choice.
- **Barcodes:** own foods, then the cache, then Open Food Facts, then USDA.
- **Caching:** provider results are cached as shared `Food` rows with no
  `userId`, keyed by source and external id. A cached row holds only public
  product data, never anything about who searched.
- **Failures:** each call times out after 5 s. If a provider fails, the
  others still answer, and the reply says which one failed so the app can
  mention it.
- **What is sent:** only the search words or the barcode leave the server.
  - Open Food Facts asks clients to identify themselves. It receives a
    generic app User-Agent with the operator's contact from `OFF_CONTACT`,
    never a user's details.
- **Logged entries** snapshot the nutrients at the moment of logging. A later
  change to a food does not rewrite past days.

## Calendar and reminders

These are read-only managed events in Calendar, like the Vault's (`managedBy:
fitness`):

- planned workouts;
- health report due dates.

## Follow-ups

- Background health refresh.
- Direct wearable connections.
- Reports under the Vault keys, if wanted.
- Offline logging (Phase 7, [ADR 0006](0006-offline-and-sync.md)).
