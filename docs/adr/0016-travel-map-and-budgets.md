# 0016 Travel map, places and budgets before Cashflow

**Status:** Accepted (chosen by the owner at the start of Phase 6: our own
built-in country map now, with Google Maps possible later; budgets kept in
Travel while Cashflow, Phase 4, waits for the currency decision).

## The map

- **Data:** Natural Earth 110m admin-0 countries (public domain), prepared
  at build time by `web/scripts/life-data.ts` into `contract/world-110m.json`.
  - Each country has its ISO code, name, bounding box and one SVG path
    using only M, L and Z.
  - The paths are already projected (Natural Earth projection) into a
    1000 × 520 frame.
  - `pnpm --filter web life:data:check` confirms the committed file matches
    the generator.
- **Drawing:** both platforms draw the same paths.
  - Web: SVG with zoom and pan.
  - Flutter: a `CustomPainter` inside `InteractiveViewer`.
  - Points and cities use the same projection function. Both test suites
    check it against `contract/test-vectors/travel.json`.
- **Colours:** visited, planned and wishlist. The palette was checked for
  colour-vision deficiency in light and dark mode.
  - The legend always shows status as text, and every place is also listed.
- **Behind an interface** (`MapView` on web, `MapViewApi` in Flutter), so a
  Google Maps view can replace it later without changing the screens.
  - Google Maps would add an API key, billing, its terms, and sending place
    coordinates to Google. That decision is left for when it is wanted.
- **Why built in first:**
  - no key, no cost and no third party sees where someone has been or plans
    to go;
  - it works the same on web and phone, and keeps working offline later
    ([ADR 0006](0006-offline-and-sync.md)).

## Location privacy

- The current position is read only when the person taps **Recenter**, after
  the platform's permission prompt (coarse location on Android). It moves
  the map and is never stored or sent.
- Pasted or shared Google and Apple Maps links are parsed on the device
  (`parseMapLink`; shared vectors). The coordinates and name are saved with
  the place; the link is kept as a link.
  - Short links (`maps.app.goo.gl`) carry no position until opened. They are
    kept as plain links, because following them would send a request to
    Google.
- "Open in maps" and "Directions" hand off to the person's chosen map app
  (Settings → map app).
- **My IDs:** trips reference passport and visa documents by id only
  (`idDocIds`). Nothing is copied; the details stay encrypted in My IDs
  ([ADR 0014](0014-vault-and-my-ids.md)).

## Budgets before Cashflow

Cashflow is on hold until the currency approach is confirmed, so Travel keeps
its own budgets for now:

- A trip has a budget currency, an optional total and optional per-category
  budgets. All amounts are integer minor units ([ADR 0004](0004-money.md)).
- An expense is recorded in the currency it was paid in, with an optional
  **personal share** for group costs. Only the share counts as spent.
- **No conversion.** Spent, remaining, progress, daily allowance and planned
  versus actual cover only expenses in the trip's currency. Other currencies
  are totalled separately and shown as "not converted".
  - The final personal trip cost is reported per currency.
- **Budget alerts:** when spending passes the trip's alert threshold (80% by
  default) or the whole budget, a notification is sent through the reminder
  engine ([ADR 0012](0012-reminders-and-notifications.md)). It is sent once
  per trip and level.

**Waiting on the Phase 4 decision:**

- conversion into the trip's currency;
- linking expenses to Cashflow;
- group splitting and settling up.

## Trips, Calendar and My Journey

- These appear in Calendar as read-only managed events (`managedBy: travel`):
  - trip dates;
  - transport;
  - reservations.
- A cancelled trip's events are removed. A completed trip keeps them, with
  reminders off.
- **Completing a trip** can mark its places as visited and add a Travel
  milestone to My Journey (shown at the Harbour).
  - The milestone links back to the trip instead of copying it.

## Follow-ups

- Google Maps view.
- Currency conversion and the Cashflow link (after Phase 4).
- Group expenses.
- Offline use (Phase 7).
- Full itinerary and booking editing in the mobile app; for now the phone
  shows them read-only.
