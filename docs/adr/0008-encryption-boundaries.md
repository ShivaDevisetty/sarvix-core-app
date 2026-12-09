# 0008 Encryption boundaries for Vault and My IDs

**Status:** Proposed. Needs an external security review before Vault ships.

## Proposed decision

- **Vault data is encrypted on the device** with AES-256-GCM before it reaches
  the API. The server stores ciphertext and the metadata needed for sync only.
- **Keys:**
  - The master password and the separate view password each derive a key with
    Argon2id, using a per-account salt and recorded parameters.
  - Neither key is sent to the server.
  - Random data keys are wrapped by those keys:
    - master key: unlocks browsing
    - view key: unlocks secret fields, history and attachments, as the spec's
      dual-password rule requires
- **Recovery:** a printable recovery key wraps the data keys a second time.
  There is no administrator recovery, and the spec forbids one.
- **Quick unlock** (passkey through WebAuthn PRF, or a biometric-protected
  platform keystore) wraps the master key only. It can never stand in for the
  view password ("No Authentication Bypass").
- **Account sign-in stays separate from Vault keys.** Resetting the account
  password does not open the Vault.
- **My IDs:**
  - identity numbers are encrypted with the same key system
  - list views show masked values
  - document images are encrypted before upload (ADR 0007)

"Zero-knowledge" must not appear in product copy until the independent review
signs off (spec).
