/**
 * Password-manager imports, parsed entirely in the browser (spec: Backup,
 * Import & Recovery). Nothing here is sent anywhere: the caller encrypts the
 * result before upload and drops the parsed text.
 */
import type { VaultCategory } from "@/contract/vault";
import { hostOf } from "./items";

export type ImportedItem = {
  category: VaultCategory;
  title: string;
  username?: string;
  url?: string;
  password?: string;
  notes?: string;
  totp?: string;
  tags: string[];
  favorite: boolean;
  info: Record<string, string>;
  secrets: Record<string, string>;
  custom: { label: string; value: string; secret: boolean }[];
};

export type ImportFormat = "bitwarden-json" | "bitwarden-csv" | "1password-csv" | "keepass-csv" | "keepass-xml" | "chrome-csv" | "firefox-csv" | "safari-csv" | "generic-csv";

export const FORMAT_LABELS: Record<ImportFormat, string> = {
  "bitwarden-json": "Bitwarden (.json)",
  "bitwarden-csv": "Bitwarden (.csv)",
  "1password-csv": "1Password (.csv)",
  "keepass-csv": "KeePass / KeePassXC (.csv)",
  "keepass-xml": "KeePass 2 (.xml)",
  "chrome-csv": "Chrome, Edge or Brave (.csv)",
  "firefox-csv": "Firefox (.csv)",
  "safari-csv": "Safari or Apple Passwords (.csv)",
  "generic-csv": "Other CSV (choose the columns)",
};

export type ImportResult = { format: ImportFormat; items: ImportedItem[]; skipped: number; warnings: string[] };

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

// --- CSV ---------------------------------------------------------------------------

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim()));
}

type Rows = { header: string[]; records: Record<string, string>[] };

function toRecords(text: string): Rows {
  const [head, ...rest] = parseCsv(text);
  if (!head) throw new Error("The file is empty");
  const header = head.map((h) => h.trim().toLowerCase());
  return { header, records: rest.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()]))) };
}

const has = (header: string[], ...cols: string[]) => cols.every((c) => header.includes(c));

export function detectCsv(header: string[]): ImportFormat {
  if (has(header, "login_uri", "login_username", "login_password")) return "bitwarden-csv";
  if (has(header, "group", "title", "username", "password", "url")) return "keepass-csv";
  if (has(header, "url", "username", "password", "httprealm")) return "firefox-csv";
  if (has(header, "title", "url", "username", "password", "otpauth")) return "safari-csv";
  if (has(header, "title", "website", "username", "password")) return "1password-csv";
  if (has(header, "name", "url", "username", "password")) return "chrome-csv";
  return "generic-csv";
}

const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

function login(r: { title?: string; url?: string; username?: string; password?: string; notes?: string; totp?: string; tags?: string[]; favorite?: boolean }): ImportedItem {
  const url = clean(r.url);
  return {
    category: "login",
    title: clean(r.title) ?? hostOf(url) ?? clean(r.username) ?? "Imported login",
    username: clean(r.username),
    url,
    password: r.password || undefined,
    notes: clean(r.notes),
    totp: clean(r.totp),
    tags: r.tags ?? [],
    favorite: r.favorite ?? false,
    info: {},
    secrets: {},
    custom: [],
  };
}

const truthy = (v: string | undefined) => ["1", "true", "yes"].includes((v ?? "").toLowerCase());

function fromCsvRows(format: ImportFormat, { records }: Rows, mapping?: ColumnMapping): ImportedItem[] {
  switch (format) {
    case "bitwarden-csv":
      return records
        .filter((r) => !r.type || r.type === "login" || r.type === "note")
        .map((r) => {
          const item = login({
            title: r.name,
            url: r.login_uri?.split(",")[0],
            username: r.login_username,
            password: r.login_password,
            notes: r.notes,
            totp: r.login_totp,
            tags: r.folder ? [r.folder] : [],
            favorite: truthy(r.favorite),
          });
          if (r.type === "note") item.category = "note";
          for (const line of (r.fields ?? "").split("\n")) {
            const at = line.indexOf(": ");
            if (at > 0) item.custom.push({ label: line.slice(0, at), value: line.slice(at + 2), secret: true });
          }
          return item;
        });
    case "1password-csv":
      return records.map((r) =>
        login({
          title: r.title,
          url: r.website ?? r.url,
          username: r.username,
          password: r.password,
          notes: r.notes,
          totp: r.otpauth,
          tags: (r.tags ?? "").split(/[;,]/).map((t) => t.trim()).filter(Boolean),
          favorite: truthy(r.favorite),
        }),
      );
    case "keepass-csv":
      return records.map((r) =>
        login({ title: r.title, url: r.url, username: r.username, password: r.password, notes: r.notes, totp: r.totp, tags: r.group && r.group !== "Root" ? [r.group] : [] }),
      );
    case "chrome-csv":
      return records.map((r) => login({ title: r.name, url: r.url, username: r.username, password: r.password, notes: r.note }));
    case "firefox-csv":
      return records.filter((r) => r.url !== "chrome://FirefoxAccounts").map((r) => login({ url: r.url, username: r.username, password: r.password }));
    case "safari-csv":
      return records.map((r) => login({ title: r.title, url: r.url, username: r.username, password: r.password, notes: r.notes, totp: r.otpauth }));
    case "generic-csv": {
      if (!mapping) throw new Error("Choose which columns hold the title, username and password");
      return records.map((r) =>
        login({
          title: mapping.title && r[mapping.title],
          url: mapping.url && r[mapping.url],
          username: mapping.username && r[mapping.username],
          password: mapping.password && r[mapping.password],
          notes: mapping.notes && r[mapping.notes],
        }),
      );
    }
    default:
      return [];
  }
}

export type ColumnMapping = { title?: string; url?: string; username?: string; password?: string; notes?: string };

/** Column names of a CSV, for the mapping step. */
export const csvColumns = (text: string) => toRecords(text).header;

// --- Bitwarden JSON ------------------------------------------------------------------------

type BwItem = {
  type: number;
  name?: string;
  notes?: string | null;
  favorite?: boolean;
  folderId?: string | null;
  login?: { username?: string | null; password?: string | null; totp?: string | null; uris?: { uri?: string | null }[] | null };
  card?: { cardholderName?: string | null; brand?: string | null; number?: string | null; expMonth?: string | null; expYear?: string | null; code?: string | null };
  fields?: { name?: string | null; value?: string | null; type?: number }[] | null;
};

function fromBitwardenJson(text: string, warnings: string[]): { items: ImportedItem[]; skipped: number } {
  const data = JSON.parse(text) as { encrypted?: boolean; items?: BwItem[]; folders?: { id: string; name: string }[] };
  if (data.encrypted) throw new Error("This Bitwarden export is password-protected. Export it again as unencrypted JSON, import it, then delete the file.");
  const folders = new Map((data.folders ?? []).map((f) => [f.id, f.name]));
  let skipped = 0;
  let droppedCodes = 0;
  const items: ImportedItem[] = [];
  for (const bw of data.items ?? []) {
    const tags = bw.folderId && folders.get(bw.folderId) ? [folders.get(bw.folderId)!] : [];
    const custom = (bw.fields ?? []).filter((f) => f.name && f.value).map((f) => ({ label: f.name!, value: f.value!, secret: f.type !== 0 }));
    if (bw.type === 1) {
      items.push({
        ...login({
          title: bw.name,
          url: bw.login?.uris?.[0]?.uri ?? undefined,
          username: bw.login?.username ?? undefined,
          password: bw.login?.password ?? undefined,
          notes: bw.notes ?? undefined,
          totp: bw.login?.totp ?? undefined,
          tags,
          favorite: bw.favorite,
        }),
        custom,
      });
    } else if (bw.type === 2) {
      items.push({ ...login({ title: bw.name, notes: bw.notes ?? undefined, tags, favorite: bw.favorite }), category: "note", custom });
    } else if (bw.type === 3 && bw.card) {
      if (bw.card.code) droppedCodes++;
      const month = bw.card.expMonth?.padStart(2, "0");
      items.push({
        ...login({ title: bw.name, notes: bw.notes ?? undefined, tags, favorite: bw.favorite }),
        category: "card",
        info: Object.fromEntries(
          Object.entries({ holder: bw.card.cardholderName, issuer: bw.card.brand, expiry: month && bw.card.expYear ? `${bw.card.expYear}-${month}` : undefined }).filter(([, v]) => v),
        ) as Record<string, string>,
        secrets: bw.card.number ? { number: bw.card.number } : {},
        custom,
      });
    } else skipped++;
  }
  if (droppedCodes) warnings.push(`${droppedCodes} card security code${droppedCodes === 1 ? " was" : "s were"} left out. Sarvix does not store CVVs or PINs.`);
  return { items, skipped };
}

// --- KeePass 2 XML ------------------------------------------------------------------------------

const decodeXml = (s: string) =>
  s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
    e === "lt" ? "<" : e === "gt" ? ">" : e === "amp" ? "&" : e === "quot" ? '"' : e === "apos" ? "'" : String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)),
  );

function fromKeepassXml(text: string): { items: ImportedItem[]; skipped: number } {
  if (!text.includes("<KeePassFile")) throw new Error("This is not a KeePass 2 XML export");
  const body = text.replace(/<History>[\s\S]*?<\/History>/g, "");
  const items: ImportedItem[] = [];
  for (const entry of body.match(/<Entry>[\s\S]*?<\/Entry>/g) ?? []) {
    const fields: Record<string, string> = {};
    for (const m of entry.matchAll(/<String>\s*<Key>([\s\S]*?)<\/Key>\s*<Value[^>]*?(?:\/>|>([\s\S]*?)<\/Value>)\s*<\/String>/g)) {
      fields[decodeXml(m[1])] = decodeXml(m[2] ?? "");
    }
    const { Title, UserName, Password, URL, Notes, otp, ...rest } = fields;
    const item = login({ title: Title, username: UserName, password: Password, url: URL, notes: Notes, totp: otp });
    item.custom = Object.entries(rest)
      .filter(([, v]) => v)
      .map(([label, value]) => ({ label, value, secret: true }));
    items.push(item);
  }
  return { items, skipped: 0 };
}

// --- Entry point -------------------------------------------------------------------------------------

export function parseImport(text: string, options: { format?: ImportFormat; mapping?: ColumnMapping } = {}): ImportResult {
  if (text.length > MAX_IMPORT_BYTES) throw new Error("That file is too large to import (10 MB at most)");
  const warnings: string[] = [];
  const trimmed = text.trimStart();
  let format = options.format;
  let items: ImportedItem[];
  let skipped = 0;
  if (format === "bitwarden-json" || (!format && trimmed.startsWith("{"))) {
    format = "bitwarden-json";
    ({ items, skipped } = fromBitwardenJson(text, warnings));
  } else if (format === "keepass-xml" || (!format && trimmed.startsWith("<"))) {
    format = "keepass-xml";
    ({ items, skipped } = fromKeepassXml(text));
  } else {
    const rows = toRecords(text);
    format = format ?? detectCsv(rows.header);
    items = fromCsvRows(format, rows, options.mapping);
  }
  const usable = items.filter((i) => i.password || i.notes || Object.keys(i.secrets).length || i.username || i.custom.length);
  skipped += items.length - usable.length;
  return { format, items: usable, skipped, warnings };
}

/** Same site and username (or same title when there is no site). */
export const duplicateKey = (i: { title: string; url?: string; username?: string }) =>
  `${(hostOf(i.url) ?? i.title).toLowerCase()}|${(i.username ?? "").toLowerCase()}`;
