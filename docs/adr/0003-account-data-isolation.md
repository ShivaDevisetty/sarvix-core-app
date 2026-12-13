# 0003 Per-account data isolation

**Status:** Accepted

The spec requires that no customer can reach another customer's records
(Privacy, Account Isolation Testing).

## Decision

- Every customer-owned table has a non-null `userId` column with an index, and
  a foreign key to `users` with `ON DELETE CASCADE` so account deletion removes
  everything.
- Route handlers never take a user id from the request. They read it from the
  verified session and pass it to a data-access function that always filters
  by it. Raw Prisma calls on customer tables outside `web/src/modules/*/data.ts`
  are not allowed (enforced by review now, by a lint rule in Phase 1).
- Record ids are opaque (`cuid`), and a lookup for another account's id returns
  404, not 403, so ids reveal nothing.
- Each module adds an isolation test: create records as user A, then read,
  update and delete them as user B, expecting 404.

## Considered

PostgreSQL row-level security gives a second line of defence. It needs a
per-request session variable, which is awkward with Neon's HTTP driver. It
stays an option to revisit before the Vault release.
