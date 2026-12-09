# 0014 Vault and My IDs

**Status:** Accepted (chosen by the owner at the start of Phase 5: both modules
in one release, My IDs under the Vault keys, with password-manager import,
quick unlock and ID scanning included). It makes
[ADR 0008](0008-encryption-boundaries.md) concrete. **An independent security
review is still required before release.** Product copy must not call the
Vault "zero-knowledge" until that review signs off.

## Algorithms

The same on web and Flutter, checked by both test suites against
`contract/test-vectors/vault.json`:

| Purpose | Algorithm | Web | Flutter |
|---|---|---|---|
| Password to key | Argon2id, 46 MiB, t = 1, p = 1 (stored per Vault so it can be raised) | `hash-wasm` | `cryptography` |
| Key splitting | HKDF-SHA-256 | WebCrypto | `cryptography` |
| Encryption | AES-256-GCM, 96-bit random IV | WebCrypto | `cryptography` (+ `cryptography_flutter`) |

Text is NFC-normalised before hashing so a password typed on either platform
gives the same key. Password strength and the MRZ parser also share vectors.

## Keys

- Each password gives a key-encryption key: `Argon2id(password, salt)`. HKDF
  splits it into a **wrap key** (never leaves the device) and an **auth key**.
  The server stores only `SHA-256(auth key)`, so it can check attempts,
  rate-limit and log them without being able to decrypt anything.
- Two random 256-bit data keys:
  - **browse key**, wrapped by the master password: titles, usernames, URLs,
    tags, collection names; for My IDs the holder, authority and last four
    digits.
  - **secret key**, wrapped by the view password: passwords and history,
    secret and custom fields, notes, full ID numbers, attachment keys.
- **Recovery key:** 256 random bits shown once as grouped base32, wrapping
  both data keys. Setup does not finish until the person confirms they saved
  it. Recovery sets new passwords and turns off quick unlock everywhere. A new
  recovery key can be issued from settings (the old one stops working).
- The two passwords must differ. The device checks this, and password changes
  send a probe (the new password derived with the other password's salt) so
  the server can refuse a match without learning either password.
- There is no administrator recovery. Deleting the Vault removes every Vault
  and My IDs record.

## Envelopes and bindings

- Values: `sxv1.<iv>.<ciphertext>` (base64url).
- Files: `SXV1` + IV + ciphertext, uploaded as protected `.sxv` files.
- The AES-GCM additional data names the record and field (`item:<id>|secret`,
  `id:<id>|browse`, `file:<id>|body`, `collection:<id>|name`, `vault|backup`
  and the key-wrap labels), so ciphertext cannot be moved between records or
  fields.

## Revealing secrets

- Secret blobs are returned only by `POST …/reveal` (and `reveal-all` for the
  security check, backups and exports), which require the view auth key.
  Writing a secret needs it too.
- Every reveal or copy asks for the view password, decrypts that record and
  drops the key. Each is logged as a Vault event (never with values).
- Revealed values hide after 20 seconds or on leaving the screen. Copied
  values are cleared from the clipboard after 30 seconds (configurable) if the
  clipboard still holds them.
- 5 wrong master or view passwords lock the Vault for 15 minutes and raise a
  notification.

## Quick unlock (browse layer only)

Quick unlock wraps the browse key only; it never replaces the view password.

- **Web:** a Vault-only passkey with the WebAuthn PRF extension; the PRF
  output is the device secret. Browsers without PRF use the master password.
- **Flutter:** a random device key in the platform's secure storage.
  - Biometric: released after `local_auth` confirms the fingerprint or face.
  - PIN: the device key and the PIN go through HKDF, so the PIN alone is
    useless and the device key alone is useless. The server releases the
    wrapped key only through an attempt-limited endpoint; 5 wrong PINs revoke
    that device.
- Registering a device needs the master password. Wraps live in
  `vault_devices`; revoking one deletes its wrap. Changing the master password
  or recovering revokes every device.

## Locking and screen protection

- Keys live only in memory (a module on web, a provider on Flutter).
- The Vault locks after inactivity (5 minutes by default), by hand, when the
  browser tab has been hidden for a minute, when the app is hidden on the
  phone, and on sign-out.
- Flutter blocks screenshots and the recent-apps preview on Android
  (`FLAG_SECURE` through the `sarvix/secure_screen` channel) and covers the
  screen in the app switcher on both platforms.
- `/vault` and `/ids` get a strict Content Security Policy: same-origin
  scripts plus WebAssembly, `connect-src` limited to the API and the Have I
  Been Pwned range API, no framing.

## What the server can read

Needed for Calendar events, reminders and filters, and documented in the
privacy notes:

- Vault items: category, favourite, archived and trashed flags, collection id,
  review dates and intervals, timestamps, version.
- My IDs: document type, issuing country, a generic label ("Passport"), issue
  and expiry dates, lifetime flag, renewal status and links, reminder offsets.

Calendar titles are generic ("Passport expires", "Password review due",
"Vault backup due") and never contain numbers, names or account names.

## Calendar and reminders

- Events with `sourceType` `vault_review`, `vault_backup` or `id_expiry` are
  **managed**: one per source, kept in step by the module, shown read-only in
  the Calendar (`managedBy`), and refused by the event API (`managed_event`).
  Their reminders open `/vault` or `/ids`, which ask for unlocking first.
- Lifetime documents get no expiry event; archiving, renewing or deleting a
  document removes its event.

## Files

- Vault and My IDs attachments get a random per-file key, wrapped inside the
  record's secret blob. The encrypted file goes through the Phase 3 direct
  upload as a **protected** file: hidden from My Files lists, search,
  duplicates and previews, and checked for the `SXV1` header on completion.
- A file already in My Files can be encrypted into a document (the original is
  moved to Trash) or linked as it is, clearly labelled "not encrypted".

## Import, backup and export

- Import (web only): Bitwarden, 1Password, KeePass, Chrome, Firefox, Safari and
  generic CSV, parsed in the browser, reviewed, de-duplicated and encrypted
  before upload. The phone app points to the web: exports live on computers,
  and one set of parsers is easier to keep correct.
- Backups are encrypted under the secret key (so they need both passwords) and
  include the key wraps and KDF parameters; restore shows counts and skips
  duplicates. The account export (`/api/v1/me/export`) leaves the Vault out.
- My IDs CSV export is masked by default; a full export needs the view
  password and guards against spreadsheet formula injection.

## ID scanning

- Web: Tesseract.js with English data served from our own origin
  (`public/ocr`, copied at build time), not a CDN.
- Flutter: Google ML Kit text recognition on the device.
- Both feed the shared MRZ parser (TD1, TD2, TD3 and visas, with check
  digits) and simple date and number finders. The person reviews every field;
  images and recognised text are never stored or logged.

## Not in this release

- Offline Vault and the encrypted sync queue (Phase 7, ADR 0006).
- Imports and attachment previews on Flutter (attachments open on the web).
- Sharing Vault items with other people.

## Costs

- Argon2id at 46 MiB takes about a second on mid-range phones; it runs once
  per unlock and once per reveal.
- Forgetting both passwords and the recovery key loses the data for good.
  This is the point, and the setup screens say so.
- Client-side search only: the server cannot index Vault content.
