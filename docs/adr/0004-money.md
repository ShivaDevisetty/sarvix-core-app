# 0004 Money as integer minor units

**Status:** Accepted

The spec asks for currency precision, identical calculations on web, Android
and iOS, and no double counting.

## Decision

- Amounts are stored as `BIGINT` minor units (paise, cents, fils) next to an
  ISO 4217 code. Floats are never used for money.
- `web/src/lib/money.ts` and `mobile/lib/money/money.dart` implement the same
  functions:
  - `currencyExponent`: 0 for VND and JPY, 3 for KWD, 2 by default.
  - `toMinor` / `fromMinor`: exact parsing; input with more decimals than the
    currency allows is rejected, not rounded.
  - `allocate`: splits by weights with the largest-remainder method, so the
    parts always add up to the total.
- Both test suites run `contract/test-vectors/money.json`. A new rule or edge
  case is added there first, so the two platforms cannot drift apart.
- Exchange-rate conversion (Phase 4) stores the rate used with each record and
  rounds once, at the conversion step, half-even.
