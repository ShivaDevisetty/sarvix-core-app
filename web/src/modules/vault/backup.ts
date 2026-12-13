/**
 * Encrypted Vault backups (spec: Backup, Import & Recovery). A backup holds
 * every item and My IDs document, decrypted on the device and sealed again
 * under a fresh backup key. That key is wrapped with the view password as it
 * was when the backup was made, so the file opens even after the Vault is
 * reset. Attachments stay in the person's storage and are not included.
 */
import type { KdfParams } from "@/contract/vault";
import { AAD, deriveKek, fromB64, open, openJson, randomBytes, seal, sealJson, splitKek, toB64, VaultCryptoError } from "./crypto";

export const BACKUP_FORMAT = "sarvix-vault-backup";
const BACKUP_KEY_AAD = "vault|backup|view";

export type BackupItem = {
  id: string;
  category: string;
  favorite: boolean;
  archived: boolean;
  collection?: string;
  reviewAt: string | null;
  reviewEveryDays: number | null;
  browse: unknown;
  secret: unknown;
};

export type BackupDocument = {
  id: string;
  type: string;
  country: string;
  label: string;
  issueDate: string | null;
  expiryDate: string | null;
  lifetime: boolean;
  status: string;
  reminderDays: number[];
  browse: unknown;
  secret: unknown;
};

export type BackupPayload = { items: BackupItem[]; documents: BackupDocument[] };

export type BackupFile = {
  format: typeof BACKUP_FORMAT;
  version: 1;
  createdAt: string;
  counts: { items: number; documents: number };
  kdf: KdfParams;
  salt: string;
  backupKey: string;
  payload: string;
};

/** Seals a backup. `viewWrapKey` comes from the view password just entered. */
export async function sealBackup(payload: BackupPayload, view: { password: string; kdf: KdfParams }): Promise<BackupFile> {
  const salt = randomBytes(16);
  const kek = await deriveKek(view.password, salt, view.kdf);
  const { wrapKey } = await splitKek(kek);
  const key = randomBytes(32);
  try {
    return {
      format: BACKUP_FORMAT,
      version: 1,
      createdAt: new Date().toISOString(),
      counts: { items: payload.items.length, documents: payload.documents.length },
      kdf: view.kdf,
      salt: toB64(salt),
      backupKey: await seal(wrapKey, key, BACKUP_KEY_AAD),
      payload: await sealJson(key, payload, AAD.backup),
    };
  } finally {
    key.fill(0);
    kek.fill(0);
    wrapKey.fill(0);
  }
}

/** Checks the file's shape before asking for a password. */
export function readBackup(text: string): BackupFile {
  let data: BackupFile;
  try {
    data = JSON.parse(text) as BackupFile;
  } catch {
    throw new Error("This is not a Sarvix Vault backup");
  }
  if (data?.format !== BACKUP_FORMAT) throw new Error("This is not a Sarvix Vault backup");
  if (data.version !== 1) throw new Error("This backup was made by a newer version of Sarvix");
  if (typeof data.payload !== "string" || typeof data.backupKey !== "string" || typeof data.salt !== "string") throw new Error("This backup is damaged");
  return data;
}

/** Opens a backup with the view password it was made with. Throws on a wrong password or tampering. */
export async function openBackup(file: BackupFile, viewPassword: string): Promise<BackupPayload> {
  const kek = await deriveKek(viewPassword, fromB64(file.salt), file.kdf);
  const { wrapKey } = await splitKek(kek);
  let key: Uint8Array;
  try {
    key = await open(wrapKey, file.backupKey, BACKUP_KEY_AAD);
  } catch {
    throw new VaultCryptoError("Wrong password for this backup (use the view password from when it was made)");
  } finally {
    kek.fill(0);
    wrapKey.fill(0);
  }
  try {
    const payload = await openJson<BackupPayload>(key, file.payload, AAD.backup);
    if (!Array.isArray(payload.items) || !Array.isArray(payload.documents)) throw new VaultCryptoError("This backup is damaged");
    return payload;
  } finally {
    key.fill(0);
  }
}
