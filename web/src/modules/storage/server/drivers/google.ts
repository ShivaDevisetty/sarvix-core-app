import "server-only";
import { expectOk, ProviderError, tokenRequest, type ProviderFile, type StorageDriver } from "./types";

/**
 * Google Drive with the `drive.file` scope: Sarvix sees only files it
 * created, which avoids Google's restricted-scope security assessment
 * (docs/adr/0007). Files live in a "Sarvix Core" folder in My Drive.
 */

const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FIELDS = "id,name,size,mimeType,sha256Checksum,appProperties,parents,trashed";
const ROOT_NAME = "Sarvix Core";

const config = () => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
};

const auth = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...extra });

type DriveFile = {
  id: string;
  name: string;
  size?: string;
  mimeType: string;
  sha256Checksum?: string;
  appProperties?: Record<string, string>;
  parents?: string[];
  trashed?: boolean;
};

export const googleDriver: StorageDriver = {
  id: "google",
  label: "Google Drive",
  available: () => config() !== undefined,

  authorizeUrl({ state, codeChallenge, redirectUri }) {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: config()!.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/drive.file",
      access_type: "offline",
      prompt: "consent select_account",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }).toString();
    return url.toString();
  },

  async exchangeCode({ code, codeVerifier, redirectUri }) {
    const { clientId, clientSecret } = config()!;
    const tokens = await tokenRequest("https://oauth2.googleapis.com/token", {
      grant_type: "authorization_code",
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
    });
    const info = await expectOk(
      await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: auth(tokens.accessToken) }),
      "Google account lookup",
    );
    const user = (await info.json()) as { sub: string; email: string };
    return { tokens, account: { id: user.sub, email: user.email } };
  },

  async refresh(refreshToken) {
    const { clientId, clientSecret } = config()!;
    return tokenRequest("https://oauth2.googleapis.com/token", {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    });
  },

  async ensureRoot({ accessToken, rootId }) {
    if (rootId) {
      const existing = await fetch(`${DRIVE}/files/${rootId}?fields=id,trashed`, { headers: auth(accessToken) });
      if (existing.ok && !((await existing.json()) as { trashed?: boolean }).trashed) return rootId;
    }
    const created = await expectOk(
      await fetch(`${DRIVE}/files?fields=id`, {
        method: "POST",
        headers: auth(accessToken, { "content-type": "application/json" }),
        body: JSON.stringify({ name: ROOT_NAME, mimeType: "application/vnd.google-apps.folder" }),
      }),
      "Create Sarvix folder",
    );
    return ((await created.json()) as { id: string }).id;
  },

  async startUpload({ accessToken, rootId }, file) {
    const response = await expectOk(
      await fetch(`${UPLOAD}/files?uploadType=resumable&fields=${FIELDS}`, {
        method: "POST",
        headers: auth(accessToken, {
          "content-type": "application/json; charset=UTF-8",
          "x-upload-content-type": file.mimeType,
          "x-upload-content-length": String(file.size),
          // Lets the browser PUT to the session URL across origins.
          origin: file.origin,
        }),
        body: JSON.stringify({
          name: file.name,
          ...(rootId ? { parents: [rootId] } : {}),
          appProperties: { sarvixFileId: file.sarvixFileId },
        }),
      }),
      "Start upload",
    );
    const url = response.headers.get("location");
    if (!url) throw new ProviderError(502, "Google did not return an upload URL");
    return { url };
  },

  async getFile({ accessToken, rootId }, id) {
    const response = await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?fields=${FIELDS}`, { headers: auth(accessToken) });
    if (response.status === 404) return null;
    const f = (await (await expectOk(response, "Read file details")).json()) as DriveFile;
    return {
      id: f.id,
      name: f.name,
      size: Number(f.size ?? 0),
      mimeType: f.mimeType,
      sha256: f.sha256Checksum?.toLowerCase() ?? null,
      sarvixFileId: f.appProperties?.sarvixFileId ?? null,
      inRoot: rootId ? (f.parents ?? []).includes(rootId) : true,
      trashed: Boolean(f.trashed),
    } satisfies ProviderFile;
  },

  read({ accessToken }, id, range) {
    return fetch(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`, {
      headers: auth(accessToken, range ? { range } : {}),
    });
  },

  async rename({ accessToken }, id, name) {
    await expectOk(
      await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?fields=id`, {
        method: "PATCH",
        headers: auth(accessToken, { "content-type": "application/json" }),
        body: JSON.stringify({ name }),
      }),
      "Rename file",
    );
  },

  async copy({ accessToken, rootId }, id, file) {
    const response = await expectOk(
      await fetch(`${DRIVE}/files/${encodeURIComponent(id)}/copy?fields=id`, {
        method: "POST",
        headers: auth(accessToken, { "content-type": "application/json" }),
        body: JSON.stringify({
          name: file.name,
          ...(rootId ? { parents: [rootId] } : {}),
          appProperties: { sarvixFileId: file.sarvixFileId },
        }),
      }),
      "Copy file",
    );
    return ((await response.json()) as { id: string }).id;
  },

  async remove({ accessToken }, id) {
    // Drive's trash keeps it recoverable for 30 days.
    const response = await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?fields=id`, {
      method: "PATCH",
      headers: auth(accessToken, { "content-type": "application/json" }),
      body: JSON.stringify({ trashed: true }),
    });
    if (response.status !== 404) await expectOk(response, "Delete file");
  },

  async quota({ accessToken }) {
    const response = await expectOk(await fetch(`${DRIVE}/about?fields=storageQuota`, { headers: auth(accessToken) }), "Read storage use");
    const { storageQuota: q } = (await response.json()) as { storageQuota: { limit?: string; usage?: string } };
    return { used: Number(q.usage ?? 0), total: q.limit ? Number(q.limit) : null };
  },

  async listIds({ accessToken, rootId }) {
    const ids = new Set<string>();
    let pageToken: string | undefined;
    do {
      const url = new URL(`${DRIVE}/files`);
      url.search = new URLSearchParams({
        q: `${rootId ? `'${rootId}' in parents and ` : ""}trashed = false`,
        fields: "nextPageToken,files(id)",
        pageSize: "1000",
        ...(pageToken ? { pageToken } : {}),
      }).toString();
      const page = (await (await expectOk(await fetch(url, { headers: auth(accessToken) }), "List files")).json()) as {
        nextPageToken?: string;
        files: Array<{ id: string }>;
      };
      for (const f of page.files) ids.add(f.id);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return ids;
  },
};
