# 0021 Wealth: net worth from Cashflow, counted once

**Status:** Accepted (Phase 4, with Cashflow).

## Decision

Net worth is **computed, not copied**. It reads Cashflow's accounts and debts
as they are, and adds only what Cashflow does not hold: assets, other
liabilities and goals.

```text
net worth = account balances
          + assets (latest valuation)
          + money owed to you (open lent debts)
          + money in transit
          − credit card and other negative balances
          − money you owe (open borrowed debts)
          − other liabilities
```

- **Counted once.** An asset can be linked to a Cashflow account (a fixed
  deposit held in a savings account, for example). Its value is then that
  account's balance, and it is not added a second time.
- **Liquid net worth** counts bank, cash, savings and wallet accounts and
  assets marked "can become cash within days", minus everything owed.
- **One currency.** Everything is converted into the reporting currency with
  the same rates as Cashflow ([ADR 0020](0020-cashflow-ledger-and-rates.md)).
  An amount with no known rate is left out and its currency is listed, rather
  than guessed.
- The rule lives in `netWorth()` in `web/src/modules/cashflow/logic.ts` and
  its Dart port. Both run the net worth case in
  `contract/test-vectors/cashflow.json`.

## Assets, liabilities and history

- **Assets** (fixed deposits, retirement funds such as EPF, PPF or a 401(k),
  property, gold and silver, vehicles, investments, cash, other) keep a manual
  history of valuations. Documents attach through My Files
  ([ADR 0007](0007-attachments.md)).
- **Liabilities** are for what is not a Cashflow debt or card: tax due,
  accrued interest, a mortgage tracked only by its balance.
- **Snapshots:**
  - The hourly cron saves one per person per month. It is idempotent.
  - A person can also save one on demand.
  - The history chart reads them; past totals are never recomputed with later
    rates.
- **Goals** (net worth or liquid net worth by a date) show progress. A goal
  can add one milestone to My Journey, once, which links back to it.
- **Export:** CSV and Excel from the web.

## Not in this phase

- Market prices for investments or metals: values are entered by hand.
- Asset allocation targets and rebalancing.
