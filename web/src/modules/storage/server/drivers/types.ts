import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { StorageProvider } from "@/contract/files";

export type Tokens = { accessToken: string; refreshToken?: string; expiresAt: Date };
export type Account = { id: string; email: string };

export type ProviderFile = {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  /** Lower-case hex SHA-256 when the provider reports one. */
  sha256: string | null;
  /** The upload's Sarvix file id when the provider stores custom properties. */
  sarvixFileId: string | null;
  /** True when the file sits in Sarvix's folder (or app folder). */
  inRoot: boolean;
  trashed: boolean;
};

export type DriverContext = {
  db: PrismaClient;
  userId: string;
  accessToken: string;
  rootId: string | null;
};

/** One storage provider. OAuth methods are absent for the dev provider. */
export interface StorageDriver {
  id: StorageProvider;
  label: string;
  available(): boolean;
  authorizeUrl?(params: { state: string; codeChallenge: string; redirectUri: string }): string;
  exchangeCode?(params: { code: string; codeVerifier: string; redirectUri: string }): Promise<{ tokens: Tokens; account: Account }>;
  refresh?(refreshToken: string): Promise<Tokens>;

  /** Finds or creates the folder Sarvix stores files in. */
  ensureRoot(ctx: DriverContext): Promise<string | null>;
  /** Opens a resumable upload; returns the URL the client PUTs chunks to. */
  startUpload(
    ctx: DriverContext,
    file: { sarvixFileId: string; name: string; mimeType: string; size: number; origin: string },
  ): Promise<{ url: string; providerFileId?: string }>;
  getFile(ctx: DriverContext, providerFileId: string): Promise<ProviderFile | null>;
  /** Fetches content; `range` is an HTTP Range header value. */
  read(ctx: DriverContext, providerFileId: string, range?: string): Promise<Response>;
  rename(ctx: DriverContext, providerFileId: string, name: string): Promise<void>;
  copy(ctx: DriverContext, providerFileId: string, file: { sarvixFileId: string; name: string }): Promise<string>;
  /** Moves the file to the provider's own trash or recycle bin. */
  remove(ctx: DriverContext, providerFileId: string): Promise<void>;
  quota(ctx: DriverContext): Promise<{ used: number; total: number | null }>;
  /** Ids of every file still present in Sarvix's folder. */
  listIds(ctx: DriverContext): Promise<Set<string>>;
}

/** The provider no longer accepts the saved sign-in. */
export class ReconnectNeeded extends Error {}

/** A provider call failed; `status` is the provider's HTTP status. */
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function expectOk(response: Response, what: string): Promise<Response> {
  if (response.ok) return response;
  if (response.status === 401) throw new ReconnectNeeded(`${what}: unauthorised`);
  const text = await response.text().catch(() => "");
  throw new ProviderError(response.status, `${what} failed (${response.status}): ${text.slice(0, 300)}`);
}

export async function tokenRequest(url: string, body: Record<string, string>): Promise<Tokens & { raw: Record<string, unknown> }> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(body),
  });
  const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    if (raw.error === "invalid_grant") throw new ReconnectNeeded(String(raw.error_description ?? "invalid_grant"));
    throw new ProviderError(response.status, `Token request failed: ${String(raw.error ?? response.status)}`);
  }
  return {
    raw,
    accessToken: String(raw.access_token),
    refreshToken: typeof raw.refresh_token === "string" ? raw.refresh_token : undefined,
    expiresAt: new Date(Date.now() + (Number(raw.expires_in) || 3600) * 1000),
  };
}
