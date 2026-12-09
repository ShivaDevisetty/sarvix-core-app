# 0006 Offline and sync model

**Status:** Proposed

Most modules require offline access with later synchronisation.

## Proposed decision

- **Server is the source of truth.** Clients keep a local copy:
  - mobile: Drift on SQLite, encrypted with SQLCipher
  - web: IndexedDB, through the PWA service worker
- **Writes go to an outbox first.** Each write is recorded as an operation with
  a client-generated id and replayed in order. Retries are safe because the
  server ignores operation ids it has already applied (idempotent).
- **Every record has a version.**
  - Each record carries `updatedAt` and a version number.
  - The server rejects an update whose base version is stale.
  - The client then keeps both copies and asks the customer, or merges field
    by field where the module defines a safe rule.
  - Never "last write wins" on money.
- **Deletions are soft.** A deleted record keeps a `deletedAt` tombstone so
  other devices learn of the deletion. This also provides the spec's
  "Recently Deleted" recovery.
- **Pull sync uses a cursor.** Clients ask for changes since their last cursor.

Built module by module from Phase 2; hardened in Phase 7.
