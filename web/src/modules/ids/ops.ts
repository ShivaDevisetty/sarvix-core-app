"use client";

import type { CreateIdDocument, IdDocument, UpdateIdDocument } from "@/contract/vault";
import { api } from "@/lib/api-client";
import { AAD, sealJson } from "@/modules/vault/crypto";
import { openBrowse, revealSecret, sealBrowse, withSecretKey } from "@/modules/vault/session";
import type { DocBrowse, DocSecret } from "./types";

export type DocInput = Omit<CreateIdDocument, "browseBlob" | "secretBlob" | "authView"> & { browse: DocBrowse; secret: DocSecret };
export type DocRow = IdDocument & { browse: DocBrowse };

export const openDoc = async (d: IdDocument): Promise<DocRow> => ({ ...d, browse: await openBrowse<DocBrowse>(AAD.idBrowse(d.id), d.browseBlob) });

async function body(input: DocInput, key: Uint8Array, authView: string): Promise<CreateIdDocument> {
  const { browse, secret, ...meta } = input;
  return {
    ...meta,
    browseBlob: await sealBrowse(AAD.idBrowse(input.id), browse),
    secretBlob: await sealJson(key, secret, AAD.idSecret(input.id)),
    authView,
  };
}

export const createDoc = (view: string, input: DocInput) =>
  withSecretKey(view, async (key, authView) => api<IdDocument>("/api/v1/ids", { method: "POST", body: await body(input, key, authView) }));

/** Adds the replacement and marks `oldId` renewed. */
export const renewDoc = (view: string, oldId: string, input: DocInput) =>
  withSecretKey(view, async (key, authView) => api<IdDocument>(`/api/v1/ids/${oldId}/renew`, { method: "POST", body: await body(input, key, authView) }));

type Meta = Omit<UpdateIdDocument, "version" | "browseBlob" | "secretBlob" | "authView">;

export async function updateDocMeta(doc: IdDocument, meta: Meta, browse?: DocBrowse) {
  return api<IdDocument>(`/api/v1/ids/${doc.id}`, {
    method: "PATCH",
    body: { version: doc.version, ...meta, ...(browse ? { browseBlob: await sealBrowse(AAD.idBrowse(doc.id), browse) } : {}) },
  });
}

export const updateDocSecret = (view: string, doc: IdDocument, secret: DocSecret, browse: DocBrowse, meta: Meta = {}) =>
  withSecretKey(view, async (key, authView) =>
    api<IdDocument>(`/api/v1/ids/${doc.id}`, {
      method: "PATCH",
      body: {
        version: doc.version,
        ...meta,
        browseBlob: await sealBrowse(AAD.idBrowse(doc.id), browse),
        secretBlob: await sealJson(key, secret, AAD.idSecret(doc.id)),
        authView,
      },
    }),
  );

export const revealDoc = (id: string, view: string) => revealSecret<DocSecret>("id", id, view);
