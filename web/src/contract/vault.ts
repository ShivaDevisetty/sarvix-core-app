import { LocalDate } from "./common";
import { z } from "./zod";

/**
 * Vault and My IDs (docs/adr/0014). Every `*Blob` and wrapped key is an
 * `sxv1.<iv>.<ciphertext>` envelope made on the device; the server cannot
 * open them. `auth*` values are 32-byte keys derived on the device from a
 * password (hex); the server stores only their SHA-256.
 */

const Envelope = z
  .string()
  .max(2_000_000)
  .regex(/^sxv1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/, "Expected an encrypted envelope")
  .openapi({ example: "sxv1.AAAAAAAAAAAAAAAA.c2VjcmV0" });
const AuthKey = z.string().regex(/^[0-9a-f]{64}$/, "lower-case hex, 32 bytes");
const Salt = z.string().regex(/^[A-Za-z0-9_-]{22}$/, "16 bytes, base64url");
/** Records are created with an id from the device, because the id is bound into their encryption. */
export const RecordId = z.uuid().describe("Generated on the device (UUID)");

export const KdfParams = z
  .object({
    alg: z.literal("argon2id"),
    memoryKiB: z.int().min(19_456).max(1_048_576),
    iterations: z.int().min(1).max(10),
    parallelism: z.int().min(1).max(4),
  })
  .openapi("KdfParams");
export type KdfParams = z.infer<typeof KdfParams>;

export const VaultSettings = z
  .object({
    autoLockMinutes: z.int().min(1).max(60),
    clipboardSeconds: z.int().min(10).max(120),
    historyKeep: z.int().min(2).max(20).describe("Previous passwords kept per item (at least 2)"),
    backupReminderDays: z.int().min(0).max(365).describe("0 turns backup reminders off"),
    idWarningDays: z.int().min(7).max(365).describe("My IDs counts a document as expiring this many days ahead"),
  })
  .openapi("VaultSettings");
export type VaultSettings = z.infer<typeof VaultSettings>;

export const VaultStatus = z
  .object({
    exists: z.boolean(),
    kdf: KdfParams.nullable(),
    saltMaster: z.string().nullable(),
    saltView: z.string().nullable(),
    recoveryConfirmed: z.boolean(),
    settings: VaultSettings,
    lastBackupAt: z.iso.datetime().nullable(),
    lockedUntil: z.iso.datetime().nullable().describe("Too many wrong passwords; try again after this"),
  })
  .openapi("VaultStatus");
export type VaultStatus = z.infer<typeof VaultStatus>;

export const VaultSetupRequest = z
  .object({
    kdf: KdfParams,
    saltMaster: Salt,
    saltView: Salt,
    authMaster: AuthKey,
    authView: AuthKey,
    authRecovery: AuthKey,
    browseKeyByMaster: Envelope,
    secretKeyByView: Envelope,
    browseKeyByRecovery: Envelope,
    secretKeyByRecovery: Envelope,
  })
  .strict()
  .openapi("VaultSetupRequest");
export type VaultSetupRequest = z.infer<typeof VaultSetupRequest>;

export const MasterAuth = z.object({ authMaster: AuthKey }).strict().openapi("MasterAuth");
export const ViewAuth = z.object({ authView: AuthKey }).strict().openapi("ViewAuth");
export const UnlockResponse = z.object({ browseKeyByMaster: Envelope }).openapi("UnlockResponse");
export const ViewKeyResponse = z.object({ secretKeyByView: Envelope }).openapi("ViewKeyResponse");

const Probe = AuthKey.describe("The new password derived with the other password's salt, so the server can refuse a match");
export const ChangeMasterRequest = z
  .object({ authMaster: AuthKey, kdf: KdfParams, saltMaster: Salt, newAuthMaster: AuthKey, probe: Probe, browseKeyByMaster: Envelope })
  .strict()
  .openapi("ChangeMasterRequest");
export const ChangeViewRequest = z
  .object({ authView: AuthKey, saltView: Salt, newAuthView: AuthKey, probe: Probe, secretKeyByView: Envelope })
  .strict()
  .openapi("ChangeViewRequest");

export const RecoveryWraps = z.object({ browseKeyByRecovery: Envelope, secretKeyByRecovery: Envelope }).openapi("RecoveryWraps");
export const ReplaceRecoveryRequest = z
  .object({ authView: AuthKey, authRecovery: AuthKey, browseKeyByRecovery: Envelope, secretKeyByRecovery: Envelope })
  .strict()
  .openapi("ReplaceRecoveryRequest");

export const RecoverRequest = z
  .object({
    authRecovery: AuthKey,
    kdf: KdfParams,
    saltMaster: Salt,
    saltView: Salt,
    authMaster: AuthKey,
    authView: AuthKey,
    browseKeyByMaster: Envelope,
    secretKeyByView: Envelope,
  })
  .strict()
  .openapi("RecoverRequest");

// --- Items -------------------------------------------------------------------

export const VAULT_CATEGORIES = [
  "login",
  "email",
  "social",
  "banking",
  "card",
  "note",
  "wifi",
  "api_key",
  "ssh_key",
  "database",
  "cloud",
  "license",
  "recovery_codes",
  "shopping",
  "work",
  "custom",
] as const;
export const VaultCategory = z.enum(VAULT_CATEGORIES);
export type VaultCategory = z.infer<typeof VaultCategory>;

export const VaultItem = z
  .object({
    id: z.string(),
    category: VaultCategory,
    collectionId: z.string().nullable(),
    favorite: z.boolean(),
    archived: z.boolean(),
    browseBlob: Envelope.describe("Title, username, URL, tags… (browse key)"),
    version: z.int(),
    reviewAt: LocalDate.nullable(),
    reviewEveryDays: z.int().nullable(),
    passwordChangedAt: z.iso.datetime().nullable(),
    lastOpenedAt: z.iso.datetime().nullable(),
    deletedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("VaultItem");
export type VaultItem = z.infer<typeof VaultItem>;

export const VaultItemList = z.object({ items: z.array(VaultItem) }).openapi("VaultItemList");

export const CreateVaultItem = z
  .object({
    id: RecordId,
    category: VaultCategory,
    collectionId: z.string().nullable().optional(),
    favorite: z.boolean().optional(),
    browseBlob: Envelope,
    secretBlob: Envelope.describe("Passwords, history, secret fields (secret key)"),
    reviewAt: LocalDate.nullable().optional(),
    reviewEveryDays: z.int().min(1).max(3650).nullable().optional(),
    authView: AuthKey.describe("Writing secrets needs the view password"),
  })
  .strict()
  .openapi("CreateVaultItem");
export type CreateVaultItem = z.infer<typeof CreateVaultItem>;

export const UpdateVaultItem = z
  .object({
    version: z.int().describe("The version this change is based on; 409 if the item changed since"),
    category: VaultCategory.optional(),
    collectionId: z.string().nullable().optional(),
    favorite: z.boolean().optional(),
    archived: z.boolean().optional(),
    browseBlob: Envelope.optional(),
    secretBlob: Envelope.optional(),
    passwordChanged: z.boolean().optional(),
    reviewAt: LocalDate.nullable().optional(),
    reviewEveryDays: z.int().min(1).max(3650).nullable().optional(),
    authView: AuthKey.optional().describe("Required when secretBlob is sent"),
  })
  .strict()
  .openapi("UpdateVaultItem");
export type UpdateVaultItem = z.infer<typeof UpdateVaultItem>;

export const RevealResponse = z.object({ secretKeyByView: Envelope, secretBlob: Envelope }).openapi("RevealResponse");
export const RevealAllResponse = z
  .object({ secretKeyByView: Envelope, items: z.array(z.object({ id: z.string(), secretBlob: Envelope })) })
  .openapi("RevealAllResponse");

export const BulkCreateVaultItems = z
  .object({ authView: AuthKey, items: z.array(CreateVaultItem.omit({ authView: true })).min(1).max(500) })
  .strict()
  .openapi("BulkCreateVaultItems");

export const VaultCollection = z.object({ id: z.string(), nameBlob: Envelope }).openapi("VaultCollection");
export const VaultCollectionInput = z.object({ id: RecordId, nameBlob: Envelope }).strict().openapi("VaultCollectionInput");
export const VaultCollectionList = z.object({ collections: z.array(VaultCollection) }).openapi("VaultCollectionList");

// --- Devices ------------------------------------------------------------------

export const VaultDeviceKind = z.enum(["passkey", "biometric", "pin"]);
export const VaultDevice = z
  .object({
    id: z.string(),
    kind: VaultDeviceKind,
    label: z.string(),
    credentialId: z.string().nullable(),
    lastUsedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .openapi("VaultDevice");
export type VaultDevice = z.infer<typeof VaultDevice>;
export const VaultDeviceList = z.object({ devices: z.array(VaultDevice) }).openapi("VaultDeviceList");
export const RegisterVaultDevice = z
  .object({
    id: RecordId,
    kind: VaultDeviceKind,
    label: z.string().trim().min(1).max(80),
    credentialId: z.string().max(1024).nullable().optional(),
    wrappedKey: Envelope.describe("The browse key wrapped by the device's own key"),
    auth: AuthKey.describe("Derived from the device key; proves possession at unlock"),
    authMaster: AuthKey.describe("Registering a device needs the master password"),
  })
  .strict()
  .openapi("RegisterVaultDevice");
export const DeviceUnlockRequest = z.object({ auth: AuthKey }).strict().openapi("DeviceUnlockRequest");
export const DeviceUnlockResponse = z.object({ wrappedKey: Envelope }).openapi("DeviceUnlockResponse");

// --- History and alerts ---------------------------------------------------------

export const VAULT_EVENT_KINDS = [
  "unlock",
  "unlock_failed",
  "view_failed",
  "lockout",
  "reveal",
  "copy",
  "create",
  "update",
  "delete",
  "restore",
  "password_change",
  "device_add",
  "device_revoke",
  "device_failed",
  "backup",
  "restore_backup",
  "import",
  "recover",
  "master_change",
  "view_change",
  "export",
] as const;
export const VaultEventKind = z.enum(VAULT_EVENT_KINDS);
export const VaultEvent = z
  .object({ id: z.string(), kind: VaultEventKind, recordId: z.string().nullable(), detail: z.string(), createdAt: z.iso.datetime() })
  .openapi("VaultEvent");
export type VaultEvent = z.infer<typeof VaultEvent>;
export const VaultEventList = z.object({ events: z.array(VaultEvent) }).openapi("VaultEventList");

export const RecordEventRequest = z
  .object({ kind: z.enum(["copy", "backup", "restore_backup", "import", "export"]), recordId: z.string().max(64).optional(), detail: z.string().max(120).optional() })
  .strict()
  .openapi("RecordEventRequest");

export const SecurityAlertRequest = z
  .object({ weak: z.int().min(0), reused: z.int().min(0), breached: z.int().min(0) })
  .strict()
  .describe("Counts only; never names or values")
  .openapi("SecurityAlertRequest");

export const ResetVaultRequest = z.object({ confirm: z.literal("DELETE MY VAULT") }).strict().openapi("ResetVaultRequest");

// --- My IDs -----------------------------------------------------------------------

export const ID_TYPES = [
  "passport",
  "visa",
  "driving_licence",
  "national_id",
  "tax_id",
  "residence_permit",
  "work_permit",
  "immigration",
  "health_insurance",
  "voter_id",
  "birth_certificate",
  "membership",
  "other",
] as const;
export const IdType = z.enum(ID_TYPES);
export type IdType = z.infer<typeof IdType>;

export const ID_STATUSES = ["active", "renewal_pending", "renewed", "archived"] as const;
export const IdStatus = z.enum(ID_STATUSES);

export const ID_REMINDER_DAYS = [180, 90, 60, 30, 15, 7, 1] as const;
const ReminderDays = z
  .array(z.union(ID_REMINDER_DAYS.map((d) => z.literal(d)) as [z.ZodLiteral<180>, ...z.ZodLiteral<number>[]]))
  .max(7)
  .describe("Days before expiry to remind; one Calendar event per document carries them");

export const IdDocument = z
  .object({
    id: z.string(),
    type: IdType,
    country: z.string().length(2),
    label: z.string().describe("Generic label such as 'Passport'; no numbers or names"),
    issueDate: LocalDate.nullable(),
    expiryDate: LocalDate.nullable(),
    lifetime: z.boolean(),
    status: IdStatus,
    replacesId: z.string().nullable(),
    relatedIds: z.array(z.string()),
    reminderDays: z.array(z.int()),
    browseBlob: Envelope.describe("Holder, authority, masked number, notes (browse key)"),
    version: z.int(),
    deletedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("IdDocument");
export type IdDocument = z.infer<typeof IdDocument>;
export const IdDocumentList = z.object({ documents: z.array(IdDocument) }).openapi("IdDocumentList");

export const CreateIdDocument = z
  .object({
    id: RecordId,
    type: IdType,
    country: z.string().regex(/^[A-Z]{2}$/),
    label: z.string().trim().min(1).max(60),
    issueDate: LocalDate.nullable().optional(),
    expiryDate: LocalDate.nullable().optional(),
    lifetime: z.boolean().optional(),
    relatedIds: z.array(z.string()).max(20).optional(),
    reminderDays: ReminderDays.optional(),
    browseBlob: Envelope,
    secretBlob: Envelope.describe("Full number and confidential fields (secret key)"),
    authView: AuthKey,
  })
  .strict()
  .openapi("CreateIdDocument");
export type CreateIdDocument = z.infer<typeof CreateIdDocument>;

export const UpdateIdDocument = z
  .object({
    version: z.int(),
    type: IdType.optional(),
    country: z.string().regex(/^[A-Z]{2}$/).optional(),
    label: z.string().trim().min(1).max(60).optional(),
    issueDate: LocalDate.nullable().optional(),
    expiryDate: LocalDate.nullable().optional(),
    lifetime: z.boolean().optional(),
    status: IdStatus.optional(),
    relatedIds: z.array(z.string()).max(20).optional(),
    reminderDays: ReminderDays.optional(),
    browseBlob: Envelope.optional(),
    secretBlob: Envelope.optional(),
    authView: AuthKey.optional().describe("Required when secretBlob is sent"),
  })
  .strict()
  .openapi("UpdateIdDocument");
export type UpdateIdDocument = z.infer<typeof UpdateIdDocument>;

export const RenewIdDocument = CreateIdDocument.openapi("RenewIdDocument");

export const RevealAllRequest = z
  .object({ authView: AuthKey, purpose: z.enum(["security_check", "backup", "export"]), includeIds: z.boolean().optional() })
  .strict()
  .openapi("RevealAllRequest");
export const RevealAllSecrets = z
  .object({
    secretKeyByView: Envelope,
    items: z.array(z.object({ id: z.string(), secretBlob: Envelope })),
    documents: z.array(z.object({ id: z.string(), secretBlob: Envelope })),
  })
  .openapi("RevealAllSecrets");
export type RevealAllSecrets = z.infer<typeof RevealAllSecrets>;
