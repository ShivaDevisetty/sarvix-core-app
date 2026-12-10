# 0020 Cashflow ledger, conversion and exchange rates

**Status:** Accepted (chosen by the owner at the start of Phase 4:
multi-currency in one workspace, ECB daily rates from Frankfurter plus manual
rates).

## One workspace, many currencies

- Each account has its own currency. There are no separate country
  workspaces.
- Totals, budgets, insights and net worth show in one **reporting currency**
  (the profile's, changeable in Cashflow settings).
- Each entry stores, at the moment it is recorded:
  - its amount in the account's currency;
  - the rate it was converted at;
  - its amount in the reporting currency.

  A later rate never rewrites history.
- Conversion is `convert(minor, from, to, rate)` in `web/src/lib/money.ts`
  and `mobile/lib/money/money.dart`: exact integer maths, one rounding, half
  to even ([ADR 0004](0004-money.md)). Rates are decimal strings, never floats.

## Exchange rates

- **ECB reference rates from Frankfurter** (`FX_URL`, by default
  `https://api.frankfurter.dev/v1/latest`).
  - One request a day, after 16:35 UTC, from the existing cron. The request
    carries nothing about any person.
  - Stored once per feed date (EUR base), shared by everyone. Other pairs are
    cross rates through EUR.
  - A day without a feed (weekends, holidays) uses the latest earlier rate.
  - `FX_PROVIDER=off` turns fetching off (tests, air-gapped installs).
- **Manual rates** per person, valid from a date. A manual rate always wins
  over the ECB rate. They cover currencies the ECB does not publish (AED,
  SAR, VND and others).
- **A rate on the entry itself** overrides both for that one entry.
- **No rate known:** the form asks for one (`rate_needed`) rather than
  guessing. Screens list the currencies still missing a rate.
- Every answer says where its rate came from (same currency, manual, ECB) and
  the rate's date.

## The ledger: 12 kinds of transaction, one way to count

`POST /api/v1/cashflow/transactions` takes a `type`, and the server writes the
entries it needs inside one database transaction:

| Type | Entries | Counts as |
|---|---|---|
| Purchase / Expense | one out | expense |
| Income | one in | income |
| Split / Group Expense | one out, with the own share; one money-lent debt per person | the own share only |
| Account Transfer | out and in legs sharing a group | nothing |
| International Transfer | out leg; in leg **in transit** until marked received; fee entry | nothing, or money sent when it goes to someone else; the fee is an expense |
| Recurring Expense | an expense with a repeat rule; the cron adds each later one | expense |
| Bill / Subscription Payment | an expense that settles a bill occurrence (partly or fully) | expense |
| Money Lent / Borrowed | the cash movement and a debt | nothing |
| Debt Repayment | the cash movement, split into principal, interest and fee | interest and fees only |
| Refund | an inflow linked to the purchase | reduces that category's spending |

**The counting rules live in one place:** `web/src/modules/cashflow/logic.ts`,
ported to `mobile/lib/modules/cashflow/logic.dart`. Both run
`contract/test-vectors/cashflow.json`:

- transfer legs, lending and borrowing are never income or expense;
- a split counts only the person's own share;
- a refund reduces expense instead of adding income;
- a repayment counts only its interest (expense when paying, income when
  repaid) and fees;
- category splits divide the reporting amount by largest remainder, so the
  parts always add up.

**Balances are computed, never stored:** an account's balance is its opening
balance plus every entry that has reached it. Money in transit is shown
separately until it is received. Deleting one leg of a transfer deletes the
whole group. Deletes are soft, with Recently deleted, as in Notes.

## Planning

- **Budgets:** monthly, weekly or from a custom start day; standard or
  envelope. Unspent money rolls forward only as a recorded carry-in, never
  invented. Moving money between lines is recorded too.
- **Safe to spend** until the next pay day: cash and bank, minus bills due,
  minus fund contributions due, divided over the days left (rounded down).
- **Bills and subscriptions:** occurrences with skip, move and partial
  payment; trial-end and price-change tracking. "Mark paid" records the
  expense. Sarvix never moves money, and the screens say so.
- **Debts:** five interest methods (none, simple, compound, reducing balance,
  fixed). A payment goes to unpaid interest first; unpaid interest earns
  interest only on compound debts. Schedules, an extra-payment check,
  snowball and avalanche plans, and a reminder text to copy (the server sends
  nothing).
- Due dates appear in Calendar as managed events, and reminders go through
  the reminder engine ([ADR 0012](0012-reminders-and-notifications.md)).

## Imports, reports and exports

- **CSV statements** are parsed on the server and the file is not kept:
  1. column mapping, saved per account;
  2. date and amount format detection;
  3. review, with duplicates found by a key of account, date, amount and
     normalised description;
  4. commit.

  Reconciliation compares a statement's closing balance with the computed
  balance.
- **Insights and saved reports** are always in the reporting currency, with a
  per-currency breakdown.
- **Exports:** CSV; Excel (`web/src/lib/xlsx.ts`, a small writer with no new
  dependency); PDF through the print stylesheet. Import, the report builder
  and Excel/PDF exports are web only for now.

## Offline

- Creates carry a device-made id, so a replayed request cannot record money
  twice. The same id also makes Travel's "Add to Cashflow" once-only.
- Cashflow and Wealth are **never merged automatically**. A change made on two
  devices always goes to the conflict screen ([ADR 0006](0006-offline-and-sync.md)).
- Anything that asks a question of the server (afford, payoff, preview,
  reconcile, imports, snapshots, reminder drafts) needs a connection.
- Balances shown offline are the last fetched and update on reconnect.

## Phone entry points

`sarvix://expense/new` opens Quick Expense (a keypad, the last account,
favourites). It is reachable from:

- the "Add expense" app shortcut;
- a widget button;
- the Android Quick Settings tile;
- the iOS "Add expense" App Intent, which Back Tap and the Action button can
  run ([ADR 0018](0018-calendar-sync-and-entry-points.md)).

## Not in this phase

- Receipt scanning (OCR).
- What-if scenarios.
- Exchange-rate targets.
- Bank connections: statements come in by CSV only.
- Tax: recording and summaries only, no tax calculation.
