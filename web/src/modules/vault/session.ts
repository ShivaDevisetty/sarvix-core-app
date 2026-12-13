"use client";

/**
 * The browser side of the Vault (docs/adr/0014). Keys live only in this
 * module's memory: never in storage, never sent anywhere. The browse key is
 * held while the Vault is unlocked; the secret key is derived for one
 * operation from the view password and dropped straight after.
 */
import type { KdfParams as KdfParamsT, RevealAllSecrets, VaultStatus } from "@/contract/vault";
import { api, offlineEngine } from "@/lib/api-client";
import {
  AAD,
  DEFAULT_KDF,
  deriveKek,
  formatRecoveryKey,
  fromB64,
  open,
  openJson,
  parseRecoveryKey,
  randomBytes,
  recoveryWrapKey,
  seal,
  sealJson,
  splitKek,
  toB64,
  type KdfParams,
  hkdf,
} from "./crypto";

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

type State = { browseKey: Uint8Array; status: VaultStatus; unlockedAt: number } | null;

let state: State = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const isUnlocked = () => state !== null;
export const vaultStatus = () => state?.status ?? null;

export function lock() {
  if (!state) return;
  state.browseKey.fill(0);
  state = null;
  stopTimers();
  emit();
}

function browseKey(): Uint8Array {
  if (!state) throw new Error("The Vault is locked");
  return state.browseKey;
}

export async function getStatus() {
  return api<VaultStatus>("/api/v1/vault");
}

// --- Password-derived keys --------------------------------------------------------

async function passwordKeys(password: string, saltB64: string, kdf: KdfParamsT) {
  const kek = await deriveKek(password, fromB64(saltB64), kdf as KdfParams);
  const keys = await splitKek(kek);
  kek.fill(0);
  return { wrapKey: keys.wrapKey, auth: hex(keys.authKey) };
}

async function recoveryKeys(recovery: Uint8Array) {
  const wrapKey = await recoveryWrapKey(recovery);
  const auth = hex(await hkdf(recovery, "sarvix-vault-recovery-auth"));
  return { wrapKey, auth };
}

// --- Setup, unlock, recovery --------------------------------------------------------

/** Creates the Vault. Returns the recovery key to show once. */
export async function setupVault(master: string, view: string): Promise<string> {
  if (master === view) throw new Error("The view password must be different from the master password");
  const kdf = DEFAULT_KDF;
  const saltMaster = toB64(randomBytes(16));
  const saltView = toB64(randomBytes(16));
  const [m, v] = [await passwordKeys(master, saltMaster, kdf), await passwordKeys(view, saltView, kdf)];
  const browse = randomBytes(32);
  const secret = randomBytes(32);
  const recovery = randomBytes(32);
  const r = await recoveryKeys(recovery);
  const status = await api<VaultStatus>("/api/v1/vault", {
    method: "POST",
    body: {
      kdf,
      saltMaster,
      saltView,
      authMaster: m.auth,
      authView: v.auth,
      authRecovery: r.auth,
      browseKeyByMaster: await seal(m.wrapKey, browse, AAD.browseByMaster),
      secretKeyByView: await seal(v.wrapKey, secret, AAD.secretByView),
      browseKeyByRecovery: await seal(r.wrapKey, browse, AAD.browseByRecovery),
      secretKeyByRecovery: await seal(r.wrapKey, secret, AAD.secretByRecovery),
    },
  });
  secret.fill(0);
  start(browse, status);
  const text = formatRecoveryKey(recovery);
  recovery.fill(0);
  return text;
}

export async function unlockWithMaster(master: string) {
  const status = await getStatus();
  const m = await passwordKeys(master, status.saltMaster!, status.kdf!);
  const { browseKeyByMaster } = await api<{ browseKeyByMaster: string }>("/api/v1/vault/unlock", { method: "POST", body: { authMaster: m.auth } });
  // Offline, the saved wrapped key is opened here instead of the server
  // checking the password, so wrong tries are counted in this browser.
  const engine = offlineEngine();
  const offline = engine !== null && !engine.status.online;
  let browse: Uint8Array;
  try {
    browse = await open(m.wrapKey, browseKeyByMaster, AAD.browseByMaster);
  } catch (error) {
    if (offline) await engine.setFailedUnlocks((await engine.failedUnlocks()) + 1);
    throw error;
  }
  await engine?.setFailedUnlocks(0);
  start(browse, status);
}

/** Unlocks with a device secret (passkey PRF output or a mobile device key). */
export async function unlockWithDeviceSecret(deviceId: string, deviceSecret: Uint8Array) {
  const status = await getStatus();
  const keys = await splitKek(deviceSecret);
  const { wrappedKey } = await api<{ wrappedKey: string }>(`/api/v1/vault/devices/${deviceId}/unlock`, { method: "POST", body: { auth: hex(keys.authKey) } });
  start(await open(keys.wrapKey, wrappedKey, AAD.browseByDevice(deviceId)), status);
}

/** Wraps the browse key for a new device. Needs the master password. */
export async function deviceRegistration(deviceId: string, deviceSecret: Uint8Array, master: string) {
  const status = state?.status ?? (await getStatus());
  const m = await passwordKeys(master, status.saltMaster!, status.kdf!);
  const keys = await splitKek(deviceSecret);
  return {
    wrappedKey: await seal(keys.wrapKey, browseKey(), AAD.browseByDevice(deviceId)),
    auth: hex(keys.authKey),
    authMaster: m.auth,
  };
}

/** Makes a new recovery key (the old one stops working). Returns it to show once. */
export async function newRecoveryKey(view: string): Promise<string> {
  const recovery = randomBytes(32);
  const r = await recoveryKeys(recovery);
  await withSecretKey(view, async (secret, authView) => {
    await api("/api/v1/vault/recovery-key", {
      method: "POST",
      body: {
        authView,
        authRecovery: r.auth,
        browseKeyByRecovery: await seal(r.wrapKey, browseKey(), AAD.browseByRecovery),
        secretKeyByRecovery: await seal(r.wrapKey, secret, AAD.secretByRecovery),
      },
    });
  });
  if (state) state.status = { ...state.status, recoveryConfirmed: false };
  const text = formatRecoveryKey(recovery);
  recovery.fill(0);
  return text;
}

/** Deletes the Vault and every Vault and My IDs record. */
export async function resetVault() {
  await api("/api/v1/vault", { method: "DELETE", body: { confirm: "DELETE MY VAULT" } });
  lock();
}

export async function confirmRecoverySaved() {
  await api("/api/v1/vault/confirm-recovery", { method: "POST" });
  if (state) state.status = { ...state.status, recoveryConfirmed: true };
}

/** Sets new master and view passwords with the recovery key. */
export async function recoverVault(recoveryText: string, master: string, view: string) {
  if (master === view) throw new Error("The view password must be different from the master password");
  const recovery = parseRecoveryKey(recoveryText);
  const r = await recoveryKeys(recovery);
  recovery.fill(0);
  const wraps = await api<{ browseKeyByRecovery: string; secretKeyByRecovery: string }>("/api/v1/vault/recovery");
  const browse = await open(r.wrapKey, wraps.browseKeyByRecovery, AAD.browseByRecovery).catch(() => {
    throw new Error("That recovery key does not match this Vault");
  });
  const secret = await open(r.wrapKey, wraps.secretKeyByRecovery, AAD.secretByRecovery);
  const saltMaster = toB64(randomBytes(16));
  const saltView = toB64(randomBytes(16));
  const [m, v] = [await passwordKeys(master, saltMaster, DEFAULT_KDF), await passwordKeys(view, saltView, DEFAULT_KDF)];
  await api("/api/v1/vault/recovery", {
    method: "POST",
    body: {
      authRecovery: r.auth,
      kdf: DEFAULT_KDF,
      saltMaster,
      saltView,
      authMaster: m.auth,
      authView: v.auth,
      browseKeyByMaster: await seal(m.wrapKey, browse, AAD.browseByMaster),
      secretKeyByView: await seal(v.wrapKey, secret, AAD.secretByView),
    },
  });
  secret.fill(0);
  start(browse, await getStatus());
}

export async function changeMasterPassword(current: string, next: string) {
  const status = await getStatus();
  const old = await passwordKeys(current, status.saltMaster!, status.kdf!);
  const saltMaster = toB64(randomBytes(16));
  const fresh = await passwordKeys(next, saltMaster, DEFAULT_KDF);
  const probe = await passwordKeys(next, status.saltView!, status.kdf!);
  await api("/api/v1/vault/master-password", {
    method: "POST",
    body: {
      authMaster: old.auth,
      kdf: DEFAULT_KDF,
      saltMaster,
      newAuthMaster: fresh.auth,
      probe: probe.auth,
      browseKeyByMaster: await seal(fresh.wrapKey, browseKey(), AAD.browseByMaster),
    },
  });
}

export async function changeViewPassword(current: string, next: string) {
  const status = await getStatus();
  await withSecretKey(current, async (secret) => {
    const saltView = toB64(randomBytes(16));
    const fresh = await passwordKeys(next, saltView, status.kdf!);
    const old = await passwordKeys(current, status.saltView!, status.kdf!);
    const probe = await passwordKeys(next, status.saltMaster!, status.kdf!);
    await api("/api/v1/vault/view-password", {
      method: "POST",
      body: {
        authView: old.auth,
        saltView,
        newAuthView: fresh.auth,
        probe: probe.auth,
        secretKeyByView: await seal(fresh.wrapKey, secret, AAD.secretByView),
      },
    });
  });
}

// --- View-password operations ----------------------------------------------------------

/** Derives the view auth key. Every secret operation starts here. */
export async function viewAuth(view: string) {
  const status = state?.status ?? (await getStatus());
  return passwordKeys(view, status.saltView!, status.kdf!);
}

async function unwrapSecret(wrapKey: Uint8Array, secretKeyByView: string) {
  return open(wrapKey, secretKeyByView, AAD.secretByView);
}

/** Runs `fn` with the secret key, then wipes it. */
export async function withSecretKey<T>(view: string, fn: (secretKey: Uint8Array, authView: string) => Promise<T>): Promise<T> {
  const v = await viewAuth(view);
  const { secretKeyByView } = await api<{ secretKeyByView: string }>("/api/v1/vault/verify-view", { method: "POST", body: { authView: v.auth } });
  const key = await unwrapSecret(v.wrapKey, secretKeyByView);
  try {
    return await fn(key, v.auth);
  } finally {
    key.fill(0);
  }
}

/** Fetches and decrypts one record's secret blob. */
export async function revealSecret<T>(kind: "item" | "id", id: string, view: string): Promise<T> {
  const v = await viewAuth(view);
  const path = kind === "item" ? `/api/v1/vault/items/${id}/reveal` : `/api/v1/ids/${id}/reveal`;
  const { secretKeyByView, secretBlob } = await api<{ secretKeyByView: string; secretBlob: string }>(path, { method: "POST", body: { authView: v.auth } });
  const key = await unwrapSecret(v.wrapKey, secretKeyByView);
  try {
    return await openJson<T>(key, secretBlob, kind === "item" ? AAD.itemSecret(id) : AAD.idSecret(id));
  } finally {
    key.fill(0);
  }
}

/** Every secret at once (security check, backup, export). */
export async function revealAll(view: string, purpose: "security_check" | "backup" | "export", includeIds = false) {
  const v = await viewAuth(view);
  const res = await api<RevealAllSecrets>("/api/v1/vault/reveal-all", { method: "POST", body: { authView: v.auth, purpose, includeIds } });
  const key = await unwrapSecret(v.wrapKey, res.secretKeyByView);
  try {
    const items = await Promise.all(res.items.map(async (i) => ({ id: i.id, secret: await openJson<unknown>(key, i.secretBlob, AAD.itemSecret(i.id)) })));
    const documents = await Promise.all(res.documents.map(async (d) => ({ id: d.id, secret: await openJson<unknown>(key, d.secretBlob, AAD.idSecret(d.id)) })));
    return { items, documents, authView: v.auth, secretKeyByView: res.secretKeyByView, viewWrapKey: v.wrapKey };
  } finally {
    key.fill(0);
  }
}

// --- Browse-layer encryption -------------------------------------------------------------

export const sealBrowse = (aad: string, value: unknown) => sealJson(browseKey(), value, aad);
export const openBrowse = <T>(aad: string, envelope: string) => openJson<T>(browseKey(), envelope, aad);

// --- Auto-lock ------------------------------------------------------------------------------

let idleTimer: ReturnType<typeof setTimeout> | undefined;
let hiddenAt: number | undefined;
const HIDDEN_LOCK_MS = 60_000;

function resetIdle() {
  if (!state) return;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(lock, state.status.settings.autoLockMinutes * 60_000);
}

function onVisibility() {
  if (document.visibilityState === "hidden") hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > HIDDEN_LOCK_MS) lock();
  else resetIdle();
}

const ACTIVITY = ["pointerdown", "keydown", "scroll"] as const;

function start(key: Uint8Array, status: VaultStatus) {
  if (state) state.browseKey.fill(0);
  state = { browseKey: key, status, unlockedAt: Date.now() };
  if (typeof window !== "undefined") {
    ACTIVITY.forEach((e) => window.addEventListener(e, resetIdle, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", lock);
  }
  resetIdle();
  emit();
}

function stopTimers() {
  clearTimeout(idleTimer);
  if (typeof window === "undefined") return;
  ACTIVITY.forEach((e) => window.removeEventListener(e, resetIdle));
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("pagehide", lock);
}

export function updateSettingsLocally(settings: VaultStatus["settings"]) {
  if (state) state.status = { ...state.status, settings };
  resetIdle();
}

// --- Clipboard ---------------------------------------------------------------------------------

let clipTimer: ReturnType<typeof setTimeout> | undefined;

/** Copies a secret and clears the clipboard after the configured time, if it still holds it. */
export async function copySecret(value: string, recordId?: string) {
  await navigator.clipboard.writeText(value);
  const seconds = state?.status.settings.clipboardSeconds ?? 30;
  clearTimeout(clipTimer);
  clipTimer = setTimeout(async () => {
    try {
      if ((await navigator.clipboard.readText()) === value) await navigator.clipboard.writeText("");
    } catch {
      // Reading may be refused; overwrite anyway so the secret does not linger.
      await navigator.clipboard.writeText("").catch(() => undefined);
    }
  }, seconds * 1000);
  void api("/api/v1/vault/events", { method: "POST", body: { kind: "copy", recordId } }).catch(() => undefined);
  return seconds;
}

export const newId = () => globalThis.crypto.randomUUID();
export { randomBytes, toB64, fromB64 };
