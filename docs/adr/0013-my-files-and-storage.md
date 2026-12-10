# 0013 My Files and storage providers

**Status:** Accepted (chosen by the owner at the start of Phase 3: uploads go
straight to the provider, Google Drive and OneDrive behind one interface,
built now with OAuth keys added later). Refines [ADR 0007](0007-attachments.md).

## Decision

### One provider, chosen once

- A person connects Google Drive or OneDrive from My Files the first time
  they need storage, not during onboarding. The choice is stored in
  `storage_connections` (one row per user) and cannot be switched; reconnecting
  must use the same provider **and the same provider account**
  (`account_mismatch` otherwise).
- Both providers sit behind one `StorageDriver` interface
  (`web/src/modules/storage/server/drivers`): sign-in, root folder, upload
  session, metadata, ranged reads, rename, copy, delete, quota. A provider is
  offered only when its OAuth client is configured.
- A **development provider** (`STORAGE_DEV_PROVIDER=1`, never in production)
  keeps bytes in the local database so My Files works without Google or
  Microsoft credentials.

### Sign-in (OAuth with PKCE)

- Google: scopes `drive.file openid email`, so Sarvix sees only the files it
  created (no restricted-scope assessment). Files live in a "Sarvix Core"
  folder.
- OneDrive: `offline_access User.Read Files.ReadWrite.AppFolder`; files live
  in the app folder (`special/approot`).
- The state value and PKCE verifier are kept server-side
  (`storage_oauth_states`, 15 minutes). Refresh tokens are sealed with
  AES-GCM using `STORAGE_TOKEN_KEY` before they are stored.
- **Login-fixation guard.** If the browser that returns from the provider is
  not signed in as the Sarvix user who started the connection (typical on a
  phone, where the app opens the system browser), the callback shows a
  confirm page with both account emails and connects only after a same-origin
  POST. The mobile app re-checks the connection when it resumes.
- An `invalid_grant` from the provider marks the connection `reconnect`; My
  Files then asks the person to sign in again.

### Uploads go straight to the provider

1. The client hashes the file (SHA-256) and calls `POST /files/uploads` with
   name, size, type and hash.
2. If the same content (hash and size) is already in My Files, the server
   answers `duplicate` and links the existing file instead (unless
   `allowDuplicate`).
3. Otherwise the server opens a resumable session (Google resumable upload,
   Graph `createUploadSession`) and returns its URL. The client PUTs 10 MiB
   chunks with `Content-Range` **without** the Sarvix token: the session URL is
   the credential, and the session token must never reach the provider.
4. The client posts the provider's file id to `/files/{id}/complete`. The
   server verifies size, folder, Google's `appProperties.sarvixFileId`, the
   provider's SHA-256 where reported (Google; OneDrive reports none, so there
   the check is size, folder and content type), and the first 4 KiB against the
   file's declared type. A mismatch removes the provider copy.

Files are limited to 250 MB because clients hash the whole file before
uploading. Accepted types are an extension allowlist; executables, HTML, SVG
and text files containing markup are always refused.

### References, folders, links

- `stored_files` rows are the stable reference: other modules link to the row
  id through `file_links` (module, record id), so renaming or moving a file never
  breaks an attachment, and one file can serve many records.
- Folders exist only in Sarvix. Renames are applied to the provider copy on a
  best-effort basis; Sarvix's name is the source of truth.
- Uploads made from a module go to an automatic folder ("Notes", "To-Do",
  "Calendar").

### Viewing

`GET /files/{id}/content` streams from the provider, supports `Range`, and
sends `Content-Security-Policy: sandbox`, `nosniff` and a private cache
header. Web shows PDF (pdf.js, no eval), images, text and CSV, audio and
video; Flutter shows images, PDF (platform renderer) and text. Other types
are offered for download only.

### Trash and housekeeping

- Trash is Sarvix-only: files stay restorable for 30 days, then the hourly job
  (`purgeFiles`, run with the reminder cron) deletes them, which sends the
  provider copy to the provider's own trash or recycle bin.
- Trashing a file that is attached to records needs confirmation
  (`409 file_linked` without `?force=1`) and removes those links.
- The same job removes uploads abandoned for more than a day and links whose
  record no longer exists.
- "Check files" (`POST /storage/sync`) marks files deleted directly in Drive or
  OneDrive as `missing`.

## Consequences

- Sarvix servers never hold file bytes in production, and uploads do not pass
  through the Worker (no request-size or CPU limits).
- Without OAuth keys only the development provider works. Production needs a
  Google Cloud OAuth client and a Microsoft Entra app registration with the
  redirect URIs `/api/v1/storage/callback/google` and `/onedrive`.
- Duplicate detection trusts the client's hash; for Google the server compares
  it with Drive's own checksum.
- Still to do: account data export does not include Phase 2 and Phase 3 data
  yet; Office, ZIP and HEIC previews; uploads larger than 250 MB (streamed
  hashing); encrypted Vault and My IDs attachments (Phase 5, ADR 0008).
