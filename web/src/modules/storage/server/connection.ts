import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { StorageProvider, StorageStatus } from "@/contract/files";
import { STORAGE_PROVIDERS } from "@/contract/files";
import { HttpError } from "@/server/api";
import { hasTokenKey, open, pkceChallenge, randomToken, seal } from "./crypto";
import { devDriver } from "./drivers/dev";
import { googleDriver } from "./drivers/google";
import { onedriveDriver } from "./drivers/onedrive";
import { ProviderError, ReconnectNeeded, type Account, type DriverContext, type StorageDriver, type Tokens } from "./drivers/types";

const DRIVERS: Record<StorageProvider, StorageDriver> = { google: googleDriver, onedrive: onedriveDriver, dev: devDriver };
export const driverFor = (provider: string) => DRIVERS[provider as StorageProvider];

const STATE_TTL_MS = 15 * 60 * 1000;
const QUOTA_TTL_MS = 60 * 60 * 1000;

export const appUrl = (request?: Request) =>
  (process.env.BETTER_AUTH_URL || (request ? new URL(request.url).origin : "http://localhost:3000")).replace(/\/$/, "");

const redirectUri = (provider: StorageProvider, request?: Request) => `${appUrl(request)}/api/v1/storage/callback/${provider}`;

export const providerAvailable = (provider: StorageProvider) =>
  DRIVERS[provider].available() && (provider === "dev" || hasTokenKey());

type Connection = NonNullable<Awaited<ReturnType<PrismaClient["storageConnection"]["findUnique"]>>>;

function toConnection(row: Connection): StorageStatus["connection"] {
  return {
    provider: row.provider as StorageProvider,
    accountEmail: row.accountEmail,
    status: row.status as "connected" | "reconnect",
    quotaUsed: row.quotaUsed === null ? null : Number(row.quotaUsed),
    quotaTotal: row.quotaTotal === null ? null : Number(row.quotaTotal),
    syncedAt: row.syncedAt?.toISOString() ?? null,
    connectedAt: row.createdAt.toISOString(),
  };
}

export async function storageStatus(db: PrismaClient, userId: string): Promise<StorageStatus> {
  let row = await db.storageConnection.findUnique({ where: { userId } });
  if (row && row.status === "connected" && (!row.quotaCheckedAt || Date.now() - row.quotaCheckedAt.getTime() > QUOTA_TTL_MS)) {
    try {
      const { driver, ctx } = await withStorage(db, userId);
      const quota = await driver.quota(ctx);
      row = await db.storageConnection.update({
        where: { userId },
        data: { quotaUsed: BigInt(quota.used), quotaTotal: quota.total === null ? null : BigInt(quota.total), quotaCheckedAt: new Date() },
      });
    } catch {
      row = await db.storageConnection.findUnique({ where: { userId } });
    }
  }
  return {
    connection: row ? toConnection(row) : null,
    providers: STORAGE_PROVIDERS.filter((p) => p !== "dev" || providerAvailable("dev")).map((id) => ({ id, available: providerAvailable(id) })),
  };
}

/** Starts connecting (or reconnecting) storage; returns where to send the person. */
export async function startConnect(db: PrismaClient, userId: string, provider: StorageProvider, request?: Request): Promise<string> {
  const existing = await db.storageConnection.findUnique({ where: { userId } });
  if (existing && existing.provider !== provider) {
    throw new HttpError(409, "provider_locked", `Your files are in ${driverFor(existing.provider).label}, which cannot be changed.`);
  }
  if (!providerAvailable(provider)) throw new HttpError(503, "provider_unavailable", `${DRIVERS[provider].label} is not set up on this server yet.`);

  const driver = DRIVERS[provider];
  if (provider === "dev") {
    await finishConnect(db, userId, "dev", { accessToken: "dev", refreshToken: "dev", expiresAt: new Date(8.64e15) }, { id: "dev", email: "Development storage" });
    return `${appUrl(request)}/files`;
  }
  await db.storageOAuthState.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const state = randomToken(32);
  const codeVerifier = randomToken(48);
  await db.storageOAuthState.create({ data: { id: state, userId, provider, codeVerifier, expiresAt: new Date(Date.now() + STATE_TTL_MS) } });
  return driver.authorizeUrl!({ state, codeChallenge: await pkceChallenge(codeVerifier), redirectUri: redirectUri(provider, request) });
}

export type CallbackOutcome =
  | { kind: "connected" }
  | { kind: "confirm"; state: string; provider: StorageProvider; providerEmail: string; sarvixEmail: string }
  | { kind: "error"; message: string };

/**
 * Handles the provider's redirect. When the browser carries the same
 * Sarvix session the flow finishes at once; otherwise (a phone's browser)
 * the person confirms which Sarvix account to connect, so a link started by
 * someone else cannot attach their storage to the wrong account.
 */
export async function handleCallback(
  db: PrismaClient,
  provider: StorageProvider,
  params: URLSearchParams,
  sessionUserId: string | null,
  request?: Request,
): Promise<CallbackOutcome> {
  const stateId = params.get("state") ?? "";
  const state = await db.storageOAuthState.findUnique({ where: { id: stateId }, include: { user: { select: { email: true } } } });
  if (!state || state.provider !== provider || state.expiresAt < new Date() || state.result !== null) {
    return { kind: "error", message: "This sign-in link has expired. Start again from My Files." };
  }
  if (params.get("error")) {
    await db.storageOAuthState.delete({ where: { id: stateId } });
    return { kind: "error", message: "The connection was cancelled. Nothing was changed." };
  }
  const driver = DRIVERS[provider];
  let result: { tokens: Tokens; account: Account };
  try {
    result = await driver.exchangeCode!({ code: params.get("code") ?? "", codeVerifier: state.codeVerifier, redirectUri: redirectUri(provider, request) });
  } catch {
    return { kind: "error", message: `${driver.label} did not accept the sign-in. Try again.` };
  }
  if (sessionUserId === state.userId) {
    await db.storageOAuthState.delete({ where: { id: stateId } });
    return finishOrError(db, state.userId, provider, result);
  }
  await db.storageOAuthState.update({
    where: { id: stateId },
    data: { result: { sealed: await seal(JSON.stringify(result)) } },
  });
  return { kind: "confirm", state: stateId, provider, providerEmail: result.account.email, sarvixEmail: maskEmail(state.user.email) };
}

export async function confirmCallback(db: PrismaClient, stateId: string): Promise<CallbackOutcome> {
  const state = await db.storageOAuthState.findUnique({ where: { id: stateId } });
  if (!state || state.expiresAt < new Date() || !state.result) return { kind: "error", message: "This sign-in link has expired. Start again from My Files." };
  await db.storageOAuthState.delete({ where: { id: stateId } });
  const parsed = JSON.parse(await open((state.result as { sealed: string }).sealed)) as { tokens: Tokens & { expiresAt: string }; account: Account };
  return finishOrError(db, state.userId, state.provider as StorageProvider, {
    tokens: { ...parsed.tokens, expiresAt: new Date(parsed.tokens.expiresAt) },
    account: parsed.account,
  });
}

async function finishOrError(db: PrismaClient, userId: string, provider: StorageProvider, result: { tokens: Tokens; account: Account }): Promise<CallbackOutcome> {
  try {
    await finishConnect(db, userId, provider, result.tokens, result.account);
    return { kind: "connected" };
  } catch (error) {
    if (error instanceof HttpError) return { kind: "error", message: error.message };
    throw error;
  }
}

async function finishConnect(db: PrismaClient, userId: string, provider: StorageProvider, tokens: Tokens, account: Account) {
  const existing = await db.storageConnection.findUnique({ where: { userId } });
  if (existing && existing.provider !== provider) throw new HttpError(409, "provider_locked", "Your storage provider cannot be changed.");
  if (existing && existing.accountId !== account.id) {
    throw new HttpError(409, "account_mismatch", `Reconnect the same account you first connected (${existing.accountEmail}).`);
  }
  const refresh = tokens.refreshToken ?? (existing ? await open(existing.refreshToken) : undefined);
  if (!refresh) throw new HttpError(502, "no_refresh_token", "The provider did not grant offline access. Try connecting again.");

  const driver = DRIVERS[provider];
  const rootId = await driver.ensureRoot({ db, userId, accessToken: tokens.accessToken, rootId: existing?.rootFolderId ?? null });
  const data = {
    accountEmail: account.email,
    refreshToken: await seal(refresh),
    accessToken: await seal(tokens.accessToken),
    accessExpiresAt: tokens.expiresAt,
    rootFolderId: rootId,
    status: "connected",
    quotaCheckedAt: null,
  };
  await db.storageConnection.upsert({
    where: { userId },
    create: { userId, provider, accountId: account.id, ...data },
    update: data,
  });
}

function maskEmail(email: string) {
  const [name = "", domain = ""] = email.split("@");
  return `${name.slice(0, 2)}${"•".repeat(Math.max(1, name.length - 2))}@${domain}`;
}

/** The driver and a fresh access token for the signed-in person's storage. */
export async function withStorage(db: PrismaClient, userId: string) {
  const conn = await db.storageConnection.findUnique({ where: { userId } });
  if (!conn) throw new HttpError(409, "storage_not_connected", "Connect Google Drive or OneDrive in My Files first.");
  if (conn.status === "reconnect") throw reconnectError(conn.provider);
  const driver = driverFor(conn.provider);
  if (!driver?.available()) throw new HttpError(503, "provider_unavailable", "Storage is not set up on this server.");

  let accessToken = conn.accessToken ? await open(conn.accessToken) : "";
  if (driver.refresh && (!conn.accessExpiresAt || conn.accessExpiresAt.getTime() < Date.now() + 60_000)) {
    try {
      const tokens = await driver.refresh(await open(conn.refreshToken));
      accessToken = tokens.accessToken;
      await db.storageConnection.update({
        where: { userId },
        data: {
          accessToken: await seal(tokens.accessToken),
          accessExpiresAt: tokens.expiresAt,
          ...(tokens.refreshToken ? { refreshToken: await seal(tokens.refreshToken) } : {}),
        },
      });
    } catch (error) {
      throw await translate(db, userId, conn.provider, error);
    }
  }
  const ctx: DriverContext = { db, userId, accessToken, rootId: conn.rootFolderId };
  return {
    conn,
    driver,
    ctx,
    /** Runs a provider call, turning provider failures into API errors. */
    call: async <T>(fn: (driver: StorageDriver, ctx: DriverContext) => Promise<T>): Promise<T> => {
      try {
        return await fn(driver, ctx);
      } catch (error) {
        throw await translate(db, userId, conn.provider, error);
      }
    },
  };
}

const reconnectError = (provider: string) =>
  new HttpError(409, "storage_reconnect", `Sarvix can no longer reach your ${driverFor(provider)?.label ?? "storage"}. Reconnect it in My Files.`);

async function translate(db: PrismaClient, userId: string, provider: string, error: unknown) {
  if (error instanceof ReconnectNeeded) {
    await db.storageConnection.update({ where: { userId }, data: { status: "reconnect" } });
    return reconnectError(provider);
  }
  if (error instanceof ProviderError) {
    if (error.status === 507 || /storageQuotaExceeded|quotaLimitReached/i.test(error.message)) {
      return new HttpError(507, "storage_full", `Your ${driverFor(provider).label} is full. Free some space and try again.`);
    }
    if (error.status === 504) return new HttpError(504, "storage_busy", error.message);
    return new HttpError(502, "storage_unavailable", `${driverFor(provider).label} did not respond as expected. Try again shortly.`);
  }
  if (error instanceof HttpError) return error;
  throw error;
}

/** Marks files removed directly in the provider as missing (and back). */
export async function syncFiles(db: PrismaClient, userId: string) {
  const { call } = await withStorage(db, userId);
  const present = await call((driver, ctx) => driver.listIds(ctx));
  const files = await db.storedFile.findMany({
    where: { userId, status: { in: ["ready", "missing"] }, providerFileId: { not: null } },
    select: { id: true, status: true, providerFileId: true },
  });
  const missing = files.filter((f) => !present.has(f.providerFileId!)).map((f) => f.id);
  const found = files.filter((f) => f.status === "missing" && present.has(f.providerFileId!)).map((f) => f.id);
  await db.$transaction([
    db.storedFile.updateMany({ where: { userId, id: { in: missing } }, data: { status: "missing" } }),
    db.storedFile.updateMany({ where: { userId, id: { in: found } }, data: { status: "ready" } }),
    db.storageConnection.update({ where: { userId }, data: { syncedAt: new Date() } }),
  ]);
  return { checked: files.length, missing: missing.length };
}
