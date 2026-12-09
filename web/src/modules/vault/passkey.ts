"use client";

/**
 * Quick unlock with a Vault passkey (WebAuthn PRF extension). The passkey's
 * PRF output is a device secret that wraps the browse key; the server keeps
 * only the wrapped key and a hash of an auth key derived from the secret.
 * It unlocks browsing only: secrets always need the view password.
 */

const PRF_SALT = new TextEncoder().encode("sarvix-vault-prf-v1").buffer as ArrayBuffer;
const STORAGE_KEY = "sarvix.vault.passkey";

type Saved = { deviceId: string; credentialId: string };

const b64u = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** This browser's registered Vault passkey, if any. Only ids, never keys. */
export function savedPasskey(): Saved | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}
export const forgetPasskey = () => localStorage.removeItem(STORAGE_KEY);

export const passkeysSupported = () => typeof window !== "undefined" && "PublicKeyCredential" in window && window.isSecureContext;

type PrfResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };

async function evaluate(credentialId: Uint8Array): Promise<Uint8Array> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: "public-key", id: credentialId.buffer as ArrayBuffer }],
      userVerification: "required",
      extensions: { prf: { eval: { first: PRF_SALT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  const first = (assertion?.getClientExtensionResults() as PrfResults | undefined)?.prf?.results?.first;
  if (!first) throw new Error("This passkey cannot unlock the Vault on this browser. Use the master password.");
  return new Uint8Array(first);
}

/** Creates a Vault-only passkey and returns its device secret. */
export async function createVaultPasskey(label: string): Promise<{ credentialId: string; secret: Uint8Array }> {
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "Sarvix Vault", id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: label, displayName: "Sarvix Vault" },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      extensions: { prf: { eval: { first: PRF_SALT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("No passkey was created");
  const results = credential.getClientExtensionResults() as PrfResults;
  if (!results.prf?.enabled && !results.prf?.results?.first) {
    throw new Error("This browser or passkey provider does not support unlocking with a passkey (PRF). Use the master password.");
  }
  const id = new Uint8Array(credential.rawId);
  const secret = results.prf.results?.first ? new Uint8Array(results.prf.results.first) : await evaluate(id);
  return { credentialId: b64u(credential.rawId), secret };
}

export function rememberPasskey(saved: Saved) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
}

/** Asks for the saved passkey and returns its device secret. */
export async function passkeySecret(saved: Saved): Promise<Uint8Array> {
  return evaluate(fromB64u(saved.credentialId));
}
