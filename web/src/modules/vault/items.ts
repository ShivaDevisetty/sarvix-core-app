/**
 * What a Vault item holds once decrypted, and the fields each category
 * offers. `browse` is readable after the master password; `secret` only with
 * the view password, one item at a time.
 */
import type { VaultCategory } from "@/contract/vault";

export type ItemBrowse = {
  title: string;
  username?: string;
  url?: string;
  tags: string[];
  /** Non-secret template fields, e.g. card holder, expiry, Wi-Fi network name. */
  info: Record<string, string>;
  /** Shown in lists: e.g. "•••• 4242" for cards. Never the secret itself. */
  hint?: string;
  twoFactor?: boolean;
};

export type HistoryEntry = { password: string; changedAt: string };

export type AttachmentRef = { id: string; fileId: string; name: string; mime: string; size: number; key: string };

export type ItemSecret = {
  password?: string;
  history: HistoryEntry[];
  /** Secret template fields, e.g. card number, API key, private key. */
  secrets: Record<string, string>;
  custom: { label: string; value: string; secret: boolean }[];
  notes?: string;
  attachments: AttachmentRef[];
};

export const emptySecret = (): ItemSecret => ({ history: [], secrets: {}, custom: [], attachments: [] });

export type FieldKind = "text" | "url" | "multiline" | "month" | "secret" | "secret-multiline";
export type TemplateField = { key: string; label: string; kind: FieldKind; placeholder?: string };

export type CategoryTemplate = {
  label: string;
  icon: string;
  /** Whether the item has a main password with history and strength checks. */
  password: boolean;
  username?: string;
  url?: boolean;
  fields: TemplateField[];
};

export const CATEGORY_TEMPLATES: Record<VaultCategory, CategoryTemplate> = {
  login: { label: "Login", icon: "🔑", password: true, username: "Username or email", url: true, fields: [] },
  email: { label: "Email account", icon: "✉️", password: true, username: "Email address", url: true, fields: [{ key: "server", label: "Mail server", kind: "text" }] },
  social: { label: "Social media", icon: "💬", password: true, username: "Username", url: true, fields: [] },
  banking: {
    label: "Banking",
    icon: "🏦",
    password: true,
    username: "Customer ID",
    url: true,
    fields: [
      { key: "bank", label: "Bank", kind: "text" },
      { key: "accountNumber", label: "Account number", kind: "secret" },
      { key: "ifsc", label: "Branch / routing code", kind: "text" },
      { key: "transactionPassword", label: "Transaction password", kind: "secret" },
    ],
  },
  card: {
    label: "Payment card",
    icon: "💳",
    password: false,
    fields: [
      { key: "holder", label: "Name on card", kind: "text" },
      { key: "number", label: "Card number", kind: "secret" },
      { key: "expiry", label: "Expiry", kind: "month" },
      { key: "issuer", label: "Issuer", kind: "text" },
      // CVV and PIN are deliberately not stored (spec: Payment card storage).
    ],
  },
  note: { label: "Secure note", icon: "📝", password: false, fields: [] },
  wifi: {
    label: "Wi-Fi",
    icon: "📶",
    password: true,
    fields: [
      { key: "ssid", label: "Network name", kind: "text" },
      { key: "security", label: "Security", kind: "text", placeholder: "WPA2, WPA3…" },
    ],
  },
  api_key: {
    label: "API key",
    icon: "🧩",
    password: false,
    url: true,
    fields: [
      { key: "service", label: "Service", kind: "text" },
      { key: "keyId", label: "Key ID", kind: "text" },
      { key: "secret", label: "Secret key", kind: "secret" },
      { key: "expires", label: "Expires", kind: "text" },
    ],
  },
  ssh_key: {
    label: "SSH key",
    icon: "🖥️",
    password: false,
    username: "User",
    fields: [
      { key: "host", label: "Host", kind: "text" },
      { key: "publicKey", label: "Public key", kind: "multiline" },
      { key: "privateKey", label: "Private key", kind: "secret-multiline" },
      { key: "passphrase", label: "Key passphrase", kind: "secret" },
    ],
  },
  database: {
    label: "Database",
    icon: "🗄️",
    password: true,
    username: "User",
    fields: [
      { key: "host", label: "Host", kind: "text" },
      { key: "port", label: "Port", kind: "text" },
      { key: "database", label: "Database", kind: "text" },
      { key: "connection", label: "Connection string", kind: "secret" },
    ],
  },
  cloud: { label: "Cloud account", icon: "☁️", password: true, username: "Account", url: true, fields: [{ key: "accountId", label: "Account ID", kind: "text" }] },
  license: {
    label: "Software licence",
    icon: "📦",
    password: false,
    fields: [
      { key: "product", label: "Product", kind: "text" },
      { key: "licensee", label: "Licensed to", kind: "text" },
      { key: "key", label: "Licence key", kind: "secret" },
    ],
  },
  recovery_codes: {
    label: "Recovery codes",
    icon: "🛟",
    password: false,
    url: true,
    fields: [{ key: "codes", label: "Codes", kind: "secret-multiline" }],
  },
  shopping: { label: "Shopping", icon: "🛍️", password: true, username: "Username or email", url: true, fields: [] },
  work: { label: "Work", icon: "💼", password: true, username: "Username", url: true, fields: [] },
  custom: { label: "Other", icon: "🔒", password: true, username: "Username", url: true, fields: [] },
};

/** Last four characters of a card or account number, for lists. */
export function maskedHint(value: string | undefined): string | undefined {
  const digits = value?.replace(/\s|-/g, "");
  return digits && digits.length >= 4 ? `•••• ${digits.slice(-4)}` : undefined;
}

export function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

/** Adds the current password to history (newest first), keeping `keep` old ones. */
export function withPasswordChange(secret: ItemSecret, next: string | undefined, keep: number, now = new Date()): ItemSecret {
  if (!secret.password || secret.password === next) return { ...secret, password: next };
  const history = [{ password: secret.password, changedAt: now.toISOString() }, ...secret.history].slice(0, Math.max(2, keep));
  return { ...secret, password: next, history };
}
