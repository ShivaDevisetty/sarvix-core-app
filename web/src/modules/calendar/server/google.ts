import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { GoogleCalendarStatus, GoogleSyncResult } from "@/contract/calendar";
import type { Recurrence } from "@/contract/common";
import { MANAGED_MODULES, managedBy, type ManagedModule } from "@/lib/managed-events";
import { lastOccurrence } from "@/lib/recurrence";
import { addDays, dateToDb, dbToDate, type LocalDate, utcToZoned } from "@/lib/time";
import { syncReminders } from "@/modules/notifications/server/reminders";
import { loadSettings } from "@/modules/settings/server/settings";
import { hasTokenKey, open, pkceChallenge, randomToken, seal } from "@/modules/storage/server/crypto";
import { expectOk, ProviderError, tokenRequest } from "@/modules/storage/server/drivers/types";
import { HttpError } from "@/server/api";
import { bumpSync } from "@/server/sync";

/**
 * Google Calendar, two-way (docs/adr/0018).
 * - Chosen Google calendars are imported into matching Sarvix calendars and
 *   kept in step with an incremental syncToken pull.
 * - Events in Sarvix's own calendars are copied to a "Sarvix" calendar the
 *   app creates in Google (scope calendar.app.created).
 * - When both sides changed, the newer change wins (events are not money).
 * - Events kept by other modules (Vault, My IDs, Fitness, Travel, Journey)
 *   are copied only when the person opts in per module, and then only with
 *   a generic title: never names, numbers, notes or places.
 */

export const PROVIDER = "google";
const STATE_PROVIDER = "google_calendar";
const API = "https://www.googleapis.com/calendar/v3";
const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.app.created",
];
const EXPORT_NAME = "Sarvix";
const STATE_TTL_MS = 15 * 60 * 1000;
const PAST_DAYS = 90;

const config = () => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
};

export const googleCalendarAvailable = () => config() !== undefined && hasTokenKey();

// --- Google API ----------------------------------------------------------------

export type GTime = { date?: string; dateTime?: string; timeZone?: string };
export type GEvent = {
  id: string;
  status?: string;
  etag?: string;
  updated?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: GTime;
  end?: GTime;
  recurrence?: string[];
  recurringEventId?: string;
  reminders?: { useDefault?: boolean; overrides?: Array<{ method: string; minutes: number }> };
};
export type GCalendar = { id: string; summary: string; accessRole?: string; primary?: boolean; timeZone?: string };

export interface GoogleCalendarApi {
  listCalendars(): Promise<GCalendar[]>;
  createCalendar(name: string, timeZone: string): Promise<GCalendar>;
  /** Changes since `syncToken`, or everything from `timeMin`; "expired" when the token is no longer valid. */
  listEvents(calendarId: string, from: { syncToken?: string; timeMin?: string }): Promise<{ items: GEvent[]; nextSyncToken: string } | "expired">;
  insertEvent(calendarId: string, event: Partial<GEvent>): Promise<GEvent>;
  patchEvent(calendarId: string, eventId: string, event: Partial<GEvent>): Promise<GEvent>;
  deleteEvent(calendarId: string, eventId: string): Promise<void>;
  deleteCalendar(calendarId: string): Promise<void>;
}

export class ReconnectGoogle extends Error {}

export function httpApi(accessToken: string, fetcher: typeof fetch = fetch): GoogleCalendarApi {
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetcher(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${accessToken}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) throw new ReconnectGoogle();
    return res;
  };
  const enc = encodeURIComponent;
  return {
    async listCalendars() {
      const out: GCalendar[] = [];
      let page: string | undefined;
      do {
        const res = await expectOk(await call("GET", `/users/me/calendarList?maxResults=250${page ? `&pageToken=${enc(page)}` : ""}`), "Google calendar list");
        const body = (await res.json()) as { items?: GCalendar[]; nextPageToken?: string };
        out.push(...(body.items ?? []));
        page = body.nextPageToken;
      } while (page);
      return out;
    },
    async createCalendar(name, timeZone) {
      return (await (await expectOk(await call("POST", "/calendars", { summary: name, timeZone }), "Google calendar create")).json()) as GCalendar;
    },
    async listEvents(calendarId, from) {
      const items: GEvent[] = [];
      let page: string | undefined;
      for (;;) {
        const q = new URLSearchParams({ maxResults: "250", showDeleted: "true" });
        if (from.syncToken) q.set("syncToken", from.syncToken);
        else if (from.timeMin) q.set("timeMin", from.timeMin);
        if (page) q.set("pageToken", page);
        const res = await call("GET", `/calendars/${enc(calendarId)}/events?${q}`);
        if (res.status === 410) return "expired";
        const body = (await (await expectOk(res, "Google events")).json()) as { items?: GEvent[]; nextPageToken?: string; nextSyncToken?: string };
        items.push(...(body.items ?? []));
        if (body.nextPageToken) page = body.nextPageToken;
        else return { items, nextSyncToken: body.nextSyncToken ?? "" };
      }
    },
    async insertEvent(calendarId, event) {
      return (await (await expectOk(await call("POST", `/calendars/${enc(calendarId)}/events`, event), "Google event create")).json()) as GEvent;
    },
    async patchEvent(calendarId, eventId, event) {
      return (await (await expectOk(await call("PATCH", `/calendars/${enc(calendarId)}/events/${enc(eventId)}`, event), "Google event update")).json()) as GEvent;
    },
    async deleteEvent(calendarId, eventId) {
      const res = await call("DELETE", `/calendars/${enc(calendarId)}/events/${enc(eventId)}`);
      if (res.status !== 404 && res.status !== 410) await expectOk(res, "Google event delete");
    },
    async deleteCalendar(calendarId) {
      const res = await call("DELETE", `/calendars/${enc(calendarId)}`);
      if (res.status !== 404) await expectOk(res, "Google calendar delete");
    },
  };
}

// --- Repeat rules ---------------------------------------------------------------

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export function toRrule(rule: Recurrence, allDay: boolean): string {
  const parts = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval && rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === "weekly" && rule.weekdays?.length) parts.push(`BYDAY=${rule.weekdays.map((d) => DAYS[d]).join(",")}`);
  if (rule.until) parts.push(`UNTIL=${rule.until.replaceAll("-", "")}${allDay ? "" : "T235959Z"}`);
  else if (rule.count) parts.push(`COUNT=${rule.count}`);
  return `RRULE:${parts.join(";")}`;
}

/** The subset Sarvix can show; other parts of a rule are dropped (the first one only is read). */
export function fromRrule(lines: string[] | undefined): Recurrence | null {
  const line = lines?.find((l) => l.startsWith("RRULE:"));
  if (!line) return null;
  const kv = Object.fromEntries(
    line
      .slice(6)
      .split(";")
      .map((p) => p.split("=") as [string, string]),
  );
  const freq = (kv.FREQ ?? "").toLowerCase();
  if (!["daily", "weekly", "monthly", "yearly"].includes(freq)) return null;
  const until = kv.UNTIL ? `${kv.UNTIL.slice(0, 4)}-${kv.UNTIL.slice(4, 6)}-${kv.UNTIL.slice(6, 8)}` : null;
  const weekdays = freq === "weekly" && kv.BYDAY ? kv.BYDAY.split(",").map((d) => DAYS.indexOf(d.slice(-2))).filter((d) => d >= 0) : null;
  return {
    freq: freq as Recurrence["freq"],
    interval: Math.min(365, Math.max(1, Number(kv.INTERVAL ?? 1) || 1)),
    weekdays: weekdays?.length ? weekdays : null,
    until,
    count: !until && kv.COUNT ? Math.min(1000, Number(kv.COUNT)) : null,
  };
}

// --- Mapping ---------------------------------------------------------------------

type EventRow = NonNullable<Awaited<ReturnType<PrismaClient["event"]["findUnique"]>>>;

/** Generic titles for events kept by other modules: nothing identifying leaves Sarvix. */
const GENERIC_TITLES: Record<string, string> = {
  vault_review: "Password review",
  bill_due: "Bill due",
  trial_end: "Free trial ends",
  card_due: "Card payment due",
  debt_due: "Debt due",
  vault_backup: "Vault backup reminder",
  id_expiry: "Document renewal",
  workout: "Workout",
  health_report: "Health check",
  trip: "Trip",
  trip_transport: "Travel",
  trip_reservation: "Reservation",
  milestone: "Milestone",
  certification: "Certification renewal",
};

export function toGoogle(row: EventRow): Partial<GEvent> {
  const managed = row.sourceType !== null;
  const start = dbToDate(row.startDate);
  const end = dbToDate(row.endDate);
  const recurrence = row.recurrence as Recurrence | null;
  return {
    summary: managed ? (GENERIC_TITLES[row.sourceType!] ?? "Reminder") : row.title,
    description: managed ? "" : row.description,
    location: managed ? undefined : (row.location ?? undefined),
    start: row.allDay ? { date: start } : { dateTime: row.startsAt.toISOString(), timeZone: row.timeZone },
    end: row.allDay ? { date: addDays(end, 1) } : { dateTime: row.endsAt.toISOString(), timeZone: row.timeZone },
    recurrence: recurrence ? [toRrule(recurrence, row.allDay)] : [],
    reminders: { useDefault: false, overrides: row.reminderMinutes.slice(0, 5).map((minutes) => ({ method: "popup", minutes })) },
  };
}

/** Columns for a Sarvix event from a Google one; null when it can't be shown. */
export function fromGoogle(g: GEvent, defaultZone: string) {
  if (!g.start || !g.end) return null;
  const timeZone = g.start.timeZone ?? defaultZone;
  let startDate: LocalDate;
  let endDate: LocalDate;
  let startTime: string | null = null;
  let endTime: string | null = null;
  let startsAt: Date;
  let endsAt: Date;
  const allDay = Boolean(g.start.date);
  if (allDay) {
    startDate = g.start.date!;
    endDate = addDays(g.end.date ?? addDays(startDate, 1), -1);
    if (endDate < startDate) endDate = startDate;
    startsAt = dateToDb(startDate);
    endsAt = dateToDb(addDays(endDate, 1));
  } else {
    startsAt = new Date(g.start.dateTime!);
    endsAt = new Date(g.end.dateTime!);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return null;
    if (endsAt < startsAt) endsAt = startsAt;
    const s = utcToZoned(startsAt, timeZone);
    const e = utcToZoned(endsAt, timeZone);
    ({ date: startDate, time: startTime } = s);
    ({ date: endDate, time: endTime } = e);
  }
  const recurrence = fromRrule(g.recurrence);
  const last = lastOccurrence(startDate, recurrence);
  const reminders = g.reminders?.useDefault === false ? (g.reminders.overrides ?? []).map((r) => r.minutes) : [];
  return {
    title: (g.summary ?? "").trim().slice(0, 200) || "(No title)",
    description: (g.description ?? "").slice(0, 20_000),
    location: g.location?.slice(0, 300) || null,
    allDay,
    timeZone,
    startDate: dateToDb(startDate),
    startTime,
    endDate: dateToDb(endDate),
    endTime,
    startsAt,
    endsAt,
    recurrence: recurrence ?? Prisma.DbNull,
    recurrenceEnd: last ? dateToDb(last) : null,
    reminderMinutes: [...new Set(reminders.filter((m) => m >= 0 && m <= 40_320))].sort((a, b) => a - b).slice(0, 5),
    deletedAt: null,
  };
}

// --- Connecting ------------------------------------------------------------------

const redirectUri = (origin: string) => `${origin}/api/v1/calendars/google/callback`;

export async function startGoogleConnect(db: PrismaClient, userId: string, origin: string) {
  if (!googleCalendarAvailable()) throw new HttpError(503, "provider_unavailable", "Google Calendar is not set up on this server yet.");
  await db.storageOAuthState.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const state = randomToken(32);
  const codeVerifier = randomToken(48);
  await db.storageOAuthState.create({ data: { id: state, userId, provider: STATE_PROVIDER, codeVerifier, expiresAt: new Date(Date.now() + STATE_TTL_MS) } });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config()!.clientId,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "false",
    state,
    code_challenge: await pkceChallenge(codeVerifier),
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

/**
 * Finishes connecting. Only the browser that started it (the same Sarvix
 * session) can finish, so a link can't attach a calendar to someone else.
 */
export async function finishGoogleConnect(db: PrismaClient, params: URLSearchParams, sessionUserId: string | null, origin: string): Promise<string | null> {
  const state = await db.storageOAuthState.findUnique({ where: { id: params.get("state") ?? "" } });
  if (!state || state.provider !== STATE_PROVIDER || state.expiresAt < new Date()) return "This link has expired. Start again from the Calendar.";
  await db.storageOAuthState.delete({ where: { id: state.id } });
  if (params.get("error")) return "The connection was cancelled. Nothing was changed.";
  if (sessionUserId !== state.userId) return "Finish connecting in the same browser you started from, signed in to Sarvix.";
  const { clientId, clientSecret } = config()!;
  let tokens;
  let account: { sub: string; email: string };
  try {
    tokens = await tokenRequest("https://oauth2.googleapis.com/token", {
      grant_type: "authorization_code",
      code: params.get("code") ?? "",
      code_verifier: state.codeVerifier,
      redirect_uri: redirectUri(origin),
      client_id: clientId,
      client_secret: clientSecret,
    });
    const scope = String(tokens.raw.scope ?? "");
    if (!scope.includes("calendar.events") || !scope.includes("calendar.app.created")) return "Sarvix needs both calendar permissions to sync. Try again and allow them.";
    const info = await expectOk(await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${tokens.accessToken}` } }), "Google account");
    account = (await info.json()) as { sub: string; email: string };
  } catch {
    return "Google did not accept the sign-in. Try again.";
  }
  const existing = await db.calendarConnection.findUnique({ where: { userId: state.userId } });
  if (existing && existing.accountId !== account.sub) return `Disconnect ${existing.accountEmail} first to connect a different Google account.`;
  const refresh = tokens.refreshToken ?? (existing ? await open(existing.refreshToken) : undefined);
  if (!refresh) return "Google did not grant offline access. Try connecting again.";
  const data = {
    accountEmail: account.email,
    refreshToken: await seal(refresh),
    accessToken: await seal(tokens.accessToken),
    accessExpiresAt: tokens.expiresAt,
    status: "connected",
    lastError: null,
  };
  await db.calendarConnection.upsert({ where: { userId: state.userId }, create: { userId: state.userId, accountId: account.sub, ...data }, update: data });
  return null;
}

type Connection = NonNullable<Awaited<ReturnType<PrismaClient["calendarConnection"]["findUnique"]>>>;

/** A Google API client with a fresh access token. */
export async function googleApiFor(db: PrismaClient, conn: Connection): Promise<GoogleCalendarApi> {
  let accessToken = conn.accessToken ? await open(conn.accessToken) : "";
  if (!conn.accessExpiresAt || conn.accessExpiresAt.getTime() < Date.now() + 60_000) {
    const { clientId, clientSecret } = config() ?? {};
    if (!clientId || !clientSecret) throw new HttpError(503, "provider_unavailable", "Google Calendar is not set up on this server.");
    try {
      const tokens = await tokenRequest("https://oauth2.googleapis.com/token", {
        grant_type: "refresh_token",
        refresh_token: await open(conn.refreshToken),
        client_id: clientId,
        client_secret: clientSecret,
      });
      accessToken = tokens.accessToken;
      await db.calendarConnection.update({
        where: { userId: conn.userId },
        data: { accessToken: await seal(accessToken), accessExpiresAt: tokens.expiresAt, ...(tokens.refreshToken ? { refreshToken: await seal(tokens.refreshToken) } : {}) },
      });
    } catch (error) {
      if (error instanceof ProviderError && error.status >= 400 && error.status < 500) throw new ReconnectGoogle();
      throw error;
    }
  }
  return httpApi(accessToken);
}

// --- Status and settings ---------------------------------------------------------

type ImportEntry = { id: string; name: string; syncToken: string | null; calendarId: string };
const importsOf = (conn: Connection) => (conn.imports as ImportEntry[] | null) ?? [];

export async function googleStatus(db: PrismaClient, userId: string, api?: GoogleCalendarApi): Promise<GoogleCalendarStatus> {
  const conn = await db.calendarConnection.findUnique({ where: { userId } });
  if (!conn) return { available: googleCalendarAvailable(), connection: null };
  const imported = new Set(importsOf(conn).map((i) => i.id));
  let calendars = importsOf(conn).map((i) => ({ id: i.id, name: i.name, imported: true }));
  if (conn.status === "connected") {
    try {
      const all = await (api ?? (await googleApiFor(db, conn))).listCalendars();
      calendars = all
        .filter((c) => c.id !== conn.exportCalendarId && c.accessRole !== "freeBusyReader")
        .map((c) => ({ id: c.id, name: c.summary, imported: imported.has(c.id) }));
    } catch (error) {
      if (error instanceof ReconnectGoogle) await markReconnect(db, userId);
    }
  }
  return {
    available: googleCalendarAvailable(),
    connection: {
      accountEmail: conn.accountEmail,
      status: conn.status as "connected" | "reconnect",
      syncedAt: conn.syncedAt?.toISOString() ?? null,
      lastError: conn.lastError,
      exportEnabled: conn.exportEnabled,
      exportModules: conn.exportModules.filter((m): m is ManagedModule => (MANAGED_MODULES as readonly string[]).includes(m)),
      calendars,
    },
  };
}

async function markReconnect(db: PrismaClient, userId: string) {
  await db.calendarConnection.update({ where: { userId }, data: { status: "reconnect", lastError: "Google needs you to sign in again." } });
}

async function requireConnection(db: PrismaClient, userId: string) {
  const conn = await db.calendarConnection.findUnique({ where: { userId } });
  if (!conn) throw new HttpError(409, "not_connected", "Connect Google Calendar first.");
  return conn;
}

export async function updateGoogle(
  db: PrismaClient,
  userId: string,
  input: { importCalendarIds?: string[]; exportEnabled?: boolean; exportModules?: string[] },
  api?: GoogleCalendarApi,
) {
  const conn = await requireConnection(db, userId);
  const data: Prisma.CalendarConnectionUpdateInput = {};
  if (input.exportEnabled !== undefined) data.exportEnabled = input.exportEnabled;
  if (input.exportModules !== undefined) data.exportModules = [...new Set(input.exportModules)];
  if (input.importCalendarIds !== undefined) {
    const wanted = new Set(input.importCalendarIds);
    const current = importsOf(conn);
    const names = new Map((await (api ?? (await googleApiFor(db, conn))).listCalendars()).map((c) => [c.id, c.summary]));
    const next: ImportEntry[] = [];
    for (const entry of current) {
      if (wanted.has(entry.id)) next.push(entry);
      else await removeImported(db, userId, entry);
    }
    for (const id of wanted) {
      if (next.some((e) => e.id === id)) continue;
      const name = names.get(id);
      if (!name) throw new HttpError(400, "validation_failed", "importCalendarIds: Unknown Google calendar");
      const calendar = await db.calendar.create({ data: { userId, name: name.slice(0, 60), color: "teal", externalProvider: PROVIDER, externalId: id } });
      next.push({ id, name, syncToken: null, calendarId: calendar.id });
    }
    data.imports = next;
  }
  await db.calendarConnection.update({ where: { userId }, data });
  await bumpSync(db, userId, ["calendar"]);
  return googleStatus(db, userId, api);
}

/** Stops importing a Google calendar: its copies in Sarvix are removed. */
async function removeImported(db: PrismaClient, userId: string, entry: ImportEntry) {
  const events = await db.event.findMany({ where: { userId, calendarId: entry.calendarId }, select: { id: true } });
  await db.externalEventLink.deleteMany({ where: { userId, provider: PROVIDER, externalCalendarId: entry.id } });
  await db.calendar.deleteMany({ where: { id: entry.calendarId, userId } });
  for (const e of events) await syncReminders(db, "event", e.id);
}

export async function disconnectGoogle(db: PrismaClient, userId: string, removeCopies: boolean, api?: GoogleCalendarApi) {
  const conn = await db.calendarConnection.findUnique({ where: { userId } });
  if (!conn) return;
  if (removeCopies && conn.exportCalendarId && conn.status === "connected") {
    try {
      await (api ?? (await googleApiFor(db, conn))).deleteCalendar(conn.exportCalendarId);
    } catch {
      // Best effort: the person can remove the calendar in Google.
    }
  }
  for (const entry of importsOf(conn)) await removeImported(db, userId, entry);
  await db.externalEventLink.deleteMany({ where: { userId, provider: PROVIDER } });
  await db.calendarConnection.delete({ where: { userId } });
  await bumpSync(db, userId, ["calendar"]);
}

// --- Sync ------------------------------------------------------------------------------

/** Should this Sarvix event be copied to Google? */
function exportable(row: EventRow, modules: string[]) {
  const owner = managedBy(row.sourceType);
  return owner === null ? row.sourceType === null : modules.includes(owner);
}

export async function syncGoogle(db: PrismaClient, userId: string, api?: GoogleCalendarApi, now = new Date()): Promise<GoogleSyncResult> {
  const conn = await requireConnection(db, userId);
  if (conn.status !== "connected") throw new HttpError(409, "reconnect_needed", "Google needs you to sign in again. Reconnect in the Calendar.");
  const result = { imported: 0, exported: 0, removed: 0 };
  try {
    const client = api ?? (await googleApiFor(db, conn));
    const settings = await loadSettings(db, userId);
    // An imported calendar deleted here stops being imported.
    const existing = new Set((await db.calendar.findMany({ where: { userId, externalProvider: PROVIDER }, select: { id: true } })).map((c) => c.id));
    const imports = importsOf(conn).filter((i) => existing.has(i.calendarId));
    for (const entry of imports) await pull(db, userId, client, entry, settings.timeZone, now, result);
    await push(db, userId, client, conn, imports, settings.timeZone, result);
    await db.calendarConnection.update({ where: { userId }, data: { imports, syncedAt: now, lastError: null } });
  } catch (error) {
    if (error instanceof ReconnectGoogle) {
      await markReconnect(db, userId);
      throw new HttpError(409, "reconnect_needed", "Google needs you to sign in again. Reconnect in the Calendar.");
    }
    await db.calendarConnection.update({ where: { userId }, data: { lastError: "The last sync with Google didn't finish. It will try again." } });
    throw error;
  }
  if (result.imported + result.exported + result.removed > 0) await bumpSync(db, userId, ["calendar"]);
  return result;
}

/** Google → Sarvix for one imported calendar. Newest change wins. */
async function pull(db: PrismaClient, userId: string, api: GoogleCalendarApi, entry: ImportEntry, zone: string, now: Date, result: GoogleSyncResult) {
  let page = await api.listEvents(entry.id, entry.syncToken ? { syncToken: entry.syncToken } : { timeMin: new Date(now.getTime() - PAST_DAYS * 86_400_000).toISOString() });
  if (page === "expired") {
    entry.syncToken = null;
    page = await api.listEvents(entry.id, { timeMin: new Date(now.getTime() - PAST_DAYS * 86_400_000).toISOString() });
    if (page === "expired") return;
  }
  for (const g of page.items) {
    if (g.recurringEventId) continue; // single changed occurrences of a repeat are not kept separately
    const link = await db.externalEventLink.findUnique({ where: { userId_provider_externalCalendarId_externalId: { userId, provider: PROVIDER, externalCalendarId: entry.id, externalId: g.id } } });
    const local = link ? await db.event.findFirst({ where: { id: link.eventId, userId } }) : null;
    if (g.status === "cancelled") {
      if (local && !local.deletedAt) {
        await db.event.update({ where: { id: local.id }, data: { deletedAt: now } });
        await syncReminders(db, "event", local.id);
        result.removed++;
      }
      if (link) await db.externalEventLink.delete({ where: { id: link.id } });
      continue;
    }
    const data = fromGoogle(g, zone);
    if (!data) continue;
    const remoteUpdated = g.updated ? new Date(g.updated) : now;
    if (local) {
      const changedHere = local.updatedAt.getTime() > link!.syncedVersion.getTime();
      if (changedHere && local.updatedAt >= remoteUpdated) continue; // ours is newer: push sends it
      const row = await db.event.update({ where: { id: local.id }, data });
      await db.externalEventLink.update({ where: { id: link!.id }, data: { etag: g.etag ?? null, syncedVersion: row.updatedAt } });
      await syncReminders(db, "event", row.id);
    } else {
      const row = await db.event.create({ data: { userId, calendarId: entry.calendarId, ...data } });
      if (link) await db.externalEventLink.update({ where: { id: link.id }, data: { eventId: row.id, etag: g.etag ?? null, syncedVersion: row.updatedAt } });
      else await db.externalEventLink.create({ data: { userId, provider: PROVIDER, eventId: row.id, externalCalendarId: entry.id, externalId: g.id, etag: g.etag ?? null, syncedVersion: row.updatedAt } });
      await syncReminders(db, "event", row.id);
    }
    result.imported++;
  }
  entry.syncToken = page.nextSyncToken || entry.syncToken;
}

/** Sarvix → Google: local changes since the last sync. */
async function push(
  db: PrismaClient,
  userId: string,
  api: GoogleCalendarApi,
  conn: Connection,
  imports: ImportEntry[],
  zone: string,
  result: GoogleSyncResult,
) {
  const importedCalendars = new Map(imports.map((i) => [i.calendarId, i.id]));
  let exportCalendarId = conn.exportCalendarId;

  // Changes to linked events (imported or already copied).
  const links = await db.externalEventLink.findMany({ where: { userId, provider: PROVIDER } });
  const linkedIds = new Set(links.map((l) => l.eventId));
  const rows = new Map((await db.event.findMany({ where: { userId, id: { in: [...linkedIds] } } })).map((r) => [r.id, r]));
  for (const link of links) {
    const row = rows.get(link.eventId);
    const isExport = link.externalCalendarId === exportCalendarId;
    // Gone without passing through the trash (its imported calendar was
    // removed here): only Sarvix's own copies are removed from Google.
    if (!row) {
      if (isExport) await api.deleteEvent(link.externalCalendarId, link.externalId);
      await db.externalEventLink.delete({ where: { id: link.id } });
      continue;
    }
    const unwanted = isExport && (!conn.exportEnabled || !exportable(row, conn.exportModules) || importedCalendars.has(row.calendarId));
    if (row.deletedAt || unwanted) {
      await api.deleteEvent(link.externalCalendarId, link.externalId);
      await db.externalEventLink.delete({ where: { id: link.id } });
      result.removed++;
      continue;
    }
    if (row.updatedAt.getTime() <= link.syncedVersion.getTime()) continue;
    const g = await api.patchEvent(link.externalCalendarId, link.externalId, toGoogle(row));
    await db.externalEventLink.update({ where: { id: link.id }, data: { etag: g.etag ?? null, syncedVersion: row.updatedAt } });
    result.exported++;
  }

  // New Sarvix events to copy.
  if (!conn.exportEnabled) return;
  const fresh = await db.event.findMany({
    where: { userId, deletedAt: null, id: { notIn: [...linkedIds] }, calendarId: { notIn: [...importedCalendars.keys()] } },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  for (const row of fresh.filter((r) => exportable(r, conn.exportModules))) {
    if (!exportCalendarId) {
      exportCalendarId = (await api.createCalendar(EXPORT_NAME, zone)).id;
      await db.calendarConnection.update({ where: { userId }, data: { exportCalendarId } });
    }
    const g = await api.insertEvent(exportCalendarId, toGoogle(row));
    await db.externalEventLink.create({ data: { userId, provider: PROVIDER, eventId: row.id, externalCalendarId: exportCalendarId, externalId: g.id, etag: g.etag ?? null, syncedVersion: row.updatedAt } });
    result.exported++;
  }
}

/** Run from the cron: connections not synced in the last 15 minutes. */
export async function syncDueGoogle(db: PrismaClient, now = new Date(), limit = 20) {
  if (!googleCalendarAvailable()) return { synced: 0, failed: 0 };
  const due = await db.calendarConnection.findMany({
    where: { status: "connected", OR: [{ syncedAt: null }, { syncedAt: { lt: new Date(now.getTime() - 15 * 60_000) } }] },
    orderBy: { syncedAt: { sort: "asc", nulls: "first" } },
    take: limit,
    select: { userId: true },
  });
  let synced = 0;
  let failed = 0;
  for (const { userId } of due) {
    try {
      await syncGoogle(db, userId, undefined, now);
      synced++;
    } catch {
      failed++;
    }
  }
  return { synced, failed };
}
