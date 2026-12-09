# 0006 Offline and sync model

**Status:** Accepted (Phase 7)

Most modules need to work without a connection and catch up later. This
records what was built in Phase 7 and where it differs from the Phase 0
proposal.

## Decision

### One offline layer under the API clients

Every JSON call already went through one function per platform: `api()` in
`web/src/lib/api-client.ts` and `SarvixApi.call` in
`mobile/lib/api/api_client.dart`. The offline engine sits underneath those
two functions, so module screens did not need rewriting.

- **Server is the source of truth.** Devices keep a saved copy of what they
  have read.
- **Reads.** A successful GET is saved under its path. Offline, or when the
  network fails, the saved copy is returned and screens show an "Offline,
  showing saved data" banner.
- **Pre-warm.** After sign-in, on reconnect and every six hours, a per-module
  list of GET paths is fetched so data is there offline without visiting every
  screen first.
- **Outbox.** A write made offline, or one that fails on the network, is saved
  as an operation and replayed in order when the connection returns. Each has
  a client-made id sent as `Idempotency-Key`.
- **Shown at once.** Offline writes return a local result: a create returns
  the body with a client-made id, an update returns the saved record merged
  with the change, a delete returns nothing. Saved lists are patched by id.
  Records made on the device are marked `_local` so their local version is
  never sent as `If-Match`.
- **Change counters.** `GET /api/v1/sync` returns one counter per module.
  `authedRoute` moves a module's counter on every successful write. Devices
  refresh only the saved paths of modules whose counter moved.

### Server

- **Client ids.** Create endpoints accept an `id` in cuid form, so records
  created offline keep their id and nothing needs remapping.
- **Idempotency.** `AppliedOp(userId, opId)` stores each write's response; a
  replay returns it instead of applying the write twice. Rows older than 30
  days are pruned.
- **Versions.** A write with `If-Match: <updatedAt>` that no longer matches
  returns `409 conflict`. Online writes send no `If-Match` and behave as
  before.

### Conflicts

- A `409` on replay moves the operation to the conflict list. It is never
  overwritten silently.
- The person chooses **Keep mine** (resend against the new version), **Keep
  theirs**, or **Keep both** where a duplicate makes sense (notes, tasks,
  milestones).
- Two edits to different fields merge automatically where the module allows
  it. Note bodies always ask.
- **Money never merges:** Travel expenses and budgets always ask (ADR 0004).

### Local storage

- **Phone:** an AES-GCM encrypted file store; its 256-bit key is kept in
  `flutter_secure_storage`.
- **Web:** IndexedDB (`sarvix-offline`), each value encrypted with AES-GCM
  under a non-extractable WebCrypto key kept in the same database. This stops
  casual reading of the browser profile. It does not protect against malware
  running in the browser or someone using the unlocked browser.
- **Service worker** (`web/public/sw.js`): caches pages (network first) and
  `/_next/static` (cache first), with an offline fallback page. It is
  registered as `/sw.js?offline=1` in production builds only, so development
  never serves stale pages. API calls are never cached by the service worker;
  the engine handles them.
- **Sign-out** clears the store and its key (it asks first when changes are
  still waiting). A `401` clears saved data only when nothing is waiting.

### Vault offline

- The encrypted Vault record and item ciphertext are saved like any other
  read.
- Offline unlock checks the master password by unwrapping the browse key on
  the device. A local attempt counter mirrors the server's lockout.
- A secret is saved for offline use only after it has been revealed online
  with the view password, and only when the person turned on "Vault offline"
  for this device. It stays ciphertext at rest; decrypted values are never
  written to storage.
- Vault writes that carry the view authentication need a connection.

### Sync and offline screen

Settings › Sync and offline shows the last sync, "Sync now", waiting changes,
conflicts, what each module has saved, "Clear offline data" and the Vault
offline switch.

## Differences from the Phase 0 proposal

- **No new tombstones.** Records that already had `deletedAt` keep it. Other
  deletions reach devices through the change counter and a refresh, not a
  tombstone.
- **No cursor per record.** Pull works per module (counter then refresh), not
  as a change feed per record.
- **Phone storage** is an encrypted file store, not SQLCipher: one less native
  dependency, and the data set per person is small.
- **Web pages** already loaded their data in the browser, except Home, which
  moved to browser loading. `useLoad` stayed where it was and is offline-aware
  through `api()`.

## Consequences

- Totals computed on the server (budgets, insights, overviews) update only
  after reconnecting.
- Background sync is best effort on the phone (the OS decides when it runs).
- The web store's protection is limited, as above; the Vault adds its own
  encryption on top.
