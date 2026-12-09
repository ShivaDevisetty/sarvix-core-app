import "server-only";
import { expectOk, ProviderError, tokenRequest, type ProviderFile, type StorageDriver } from "./types";

/**
 * OneDrive through Microsoft Graph with `Files.ReadWrite.AppFolder`: Sarvix
 * sees only its own app folder (Apps/Sarvix Core), the counterpart of
 * Google's drive.file scope.
 */

const GRAPH = "https://graph.microsoft.com/v1.0";
const LOGIN = "https://login.microsoftonline.com/common/oauth2/v2.0";
const SCOPE = "offline_access User.Read Files.ReadWrite.AppFolder";

const config = () => {
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
};

const auth = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...extra });
const item = (id: string) => `${GRAPH}/me/drive/items/${encodeURIComponent(id)}`;

type DriveItem = {
  id: string;
  name: string;
  size?: number;
  file?: { mimeType?: string; hashes?: { sha256Hash?: string } };
  parentReference?: { id?: string };
  deleted?: unknown;
};

export const onedriveDriver: StorageDriver = {
  id: "onedrive",
  label: "OneDrive",
  available: () => config() !== undefined,

  authorizeUrl({ state, codeChallenge, redirectUri }) {
    const url = new URL(`${LOGIN}/authorize`);
    url.search = new URLSearchParams({
      client_id: config()!.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      response_mode: "query",
      scope: SCOPE,
      prompt: "select_account",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }).toString();
    return url.toString();
  },

  async exchangeCode({ code, codeVerifier, redirectUri }) {
    const { clientId, clientSecret } = config()!;
    const tokens = await tokenRequest(`${LOGIN}/token`, {
      grant_type: "authorization_code",
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
      scope: SCOPE,
    });
    const me = await expectOk(await fetch(`${GRAPH}/me?$select=id,mail,userPrincipalName`, { headers: auth(tokens.accessToken) }), "Microsoft account lookup");
    const user = (await me.json()) as { id: string; mail?: string | null; userPrincipalName?: string };
    return { tokens, account: { id: user.id, email: user.mail || user.userPrincipalName || "" } };
  },

  async refresh(refreshToken) {
    const { clientId, clientSecret } = config()!;
    return tokenRequest(`${LOGIN}/token`, {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      scope: SCOPE,
    });
  },

  async ensureRoot({ accessToken }) {
    // Graph creates the app folder on first access.
    const response = await expectOk(await fetch(`${GRAPH}/me/drive/special/approot?$select=id`, { headers: auth(accessToken) }), "Open app folder");
    return ((await response.json()) as { id: string }).id;
  },

  async startUpload({ accessToken, rootId }, file) {
    const response = await expectOk(
      await fetch(`${item(rootId!)}:/${encodeURIComponent(file.name)}:/createUploadSession`, {
        method: "POST",
        headers: auth(accessToken, { "content-type": "application/json" }),
        body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }),
      }),
      "Start upload",
    );
    const { uploadUrl } = (await response.json()) as { uploadUrl?: string };
    if (!uploadUrl) throw new ProviderError(502, "OneDrive did not return an upload URL");
    return { url: uploadUrl };
  },

  async getFile({ accessToken, rootId }, id) {
    const response = await fetch(`${item(id)}?$select=id,name,size,file,parentReference,deleted`, { headers: auth(accessToken) });
    if (response.status === 404) return null;
    const f = (await (await expectOk(response, "Read file details")).json()) as DriveItem;
    return {
      id: f.id,
      name: f.name,
      size: f.size ?? 0,
      mimeType: f.file?.mimeType ?? "application/octet-stream",
      sha256: f.file?.hashes?.sha256Hash?.toLowerCase() ?? null,
      sarvixFileId: null,
      inRoot: f.parentReference?.id === rootId,
      trashed: f.deleted !== undefined,
    } satisfies ProviderFile;
  },

  read({ accessToken }, id, range) {
    // Graph answers with a redirect to a pre-authenticated download URL.
    return fetch(`${item(id)}/content`, { headers: auth(accessToken, range ? { range } : {}) });
  },

  async rename({ accessToken }, id, name) {
    await expectOk(
      await fetch(`${item(id)}?@microsoft.graph.conflictBehavior=rename`, {
        method: "PATCH",
        headers: auth(accessToken, { "content-type": "application/json" }),
        body: JSON.stringify({ name }),
      }),
      "Rename file",
    );
  },

  async copy({ accessToken, rootId }, id, file) {
    const started = await expectOk(
      await fetch(`${item(id)}/copy?@microsoft.graph.conflictBehavior=rename`, {
        method: "POST",
        headers: auth(accessToken, { "content-type": "application/json" }),
        body: JSON.stringify({ name: file.name, parentReference: { id: rootId } }),
      }),
      "Copy file",
    );
    // Copies run in the background; the monitor URL needs no token.
    const monitor = started.headers.get("location");
    if (!monitor) throw new ProviderError(502, "OneDrive did not return a copy monitor");
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise((r) => setTimeout(r, 500));
      const status = (await (await fetch(monitor)).json()) as { status?: string; resourceId?: string };
      if (status.status === "completed" && status.resourceId) return status.resourceId;
      if (status.status === "failed") break;
    }
    throw new ProviderError(504, "OneDrive is still copying the file; try again in a minute");
  },

  async remove({ accessToken }, id) {
    // Goes to the OneDrive recycle bin.
    const response = await fetch(item(id), { method: "DELETE", headers: auth(accessToken) });
    if (response.status !== 404) await expectOk(response, "Delete file");
  },

  async quota({ accessToken }) {
    const response = await expectOk(await fetch(`${GRAPH}/me/drive?$select=quota`, { headers: auth(accessToken) }), "Read storage use");
    const { quota } = (await response.json()) as { quota: { used?: number; total?: number } };
    return { used: quota.used ?? 0, total: quota.total ?? null };
  },

  async listIds({ accessToken, rootId }) {
    const ids = new Set<string>();
    let next: string | undefined = `${item(rootId!)}/children?$select=id&$top=999`;
    while (next) {
      const page = (await (await expectOk(await fetch(next, { headers: auth(accessToken) }), "List files")).json()) as {
        value: Array<{ id: string }>;
        "@odata.nextLink"?: string;
      };
      for (const f of page.value) ids.add(f.id);
      next = page["@odata.nextLink"];
    }
    return ids;
  },
};
