# 0007 Attachments in customer-owned storage

**Status:** Accepted

## Decision

- Files go to the customer's own Google Drive or OneDrive, chosen once at
  onboarding and never switched (spec: My Files).
- Sarvix stores only a reference:
  - provider
  - the provider's file id
  - name, MIME type, size
  - content hash (SHA-256)
- Module records link to the reference, so renaming or moving a file in My
  Files does not break the link. One file used by several records is stored
  once (deduplication by content hash).
- Google Drive uses the `drive.file` scope, so Sarvix sees only the files it
  created. This avoids Google's restricted-scope security assessment.
- Vault and My IDs attachments are encrypted on the device before upload
  (ADR 0008). My Files shows them as locked items, never as readable documents.
