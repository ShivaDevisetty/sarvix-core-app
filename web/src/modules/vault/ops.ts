"use client";

import type { CreateVaultItem, UpdateVaultItem, VaultCategory, VaultItem } from "@/contract/vault";
import { api } from "@/lib/api-client";
import { AAD, sealJson } from "./crypto";
import type { ItemBrowse, ItemSecret } from "./items";
import { revealSecret, sealBrowse, withSecretKey } from "./session";

export type NewItem = {
  id: string;
  category: VaultCategory;
  collectionId?: string | null;
  favorite?: boolean;
  reviewAt?: string | null;
  reviewEveryDays?: number | null;
  browse: ItemBrowse;
  secret: ItemSecret;
};

export async function createItem(view: string, item: NewItem): Promise<VaultItem> {
  return withSecretKey(view, async (key, authView) => {
    const body: CreateVaultItem = {
      id: item.id,
      category: item.category,
      collectionId: item.collectionId ?? null,
      favorite: item.favorite,
      reviewAt: item.reviewAt ?? null,
      reviewEveryDays: item.reviewEveryDays ?? null,
      browseBlob: await sealBrowse(AAD.itemBrowse(item.id), item.browse),
      secretBlob: await sealJson(key, item.secret, AAD.itemSecret(item.id)),
      authView,
    };
    return api<VaultItem>("/api/v1/vault/items", { method: "POST", body });
  });
}

type Meta = Omit<UpdateVaultItem, "version" | "browseBlob" | "secretBlob" | "authView" | "passwordChanged">;

/** Changes that need no secret: favourite, archive, collection, review dates, browse fields. */
export async function updateItem(row: VaultItem, meta: Meta, browse?: ItemBrowse): Promise<VaultItem> {
  return api<VaultItem>(`/api/v1/vault/items/${row.id}`, {
    method: "PATCH",
    body: { version: row.version, ...meta, ...(browse ? { browseBlob: await sealBrowse(AAD.itemBrowse(row.id), browse) } : {}) },
  });
}

/** Writes a new secret blob (and optionally browse fields), with the view password. */
export async function updateItemSecret(
  view: string,
  row: VaultItem,
  secret: ItemSecret,
  options: { browse?: ItemBrowse; meta?: Meta; passwordChanged?: boolean } = {},
): Promise<VaultItem> {
  return withSecretKey(view, async (key, authView) =>
    api<VaultItem>(`/api/v1/vault/items/${row.id}`, {
      method: "PATCH",
      body: {
        version: row.version,
        ...options.meta,
        ...(options.browse ? { browseBlob: await sealBrowse(AAD.itemBrowse(row.id), options.browse) } : {}),
        secretBlob: await sealJson(key, secret, AAD.itemSecret(row.id)),
        passwordChanged: options.passwordChanged,
        authView,
      },
    }),
  );
}

export const revealItemSecret = (id: string, view: string) => revealSecret<ItemSecret>("item", id, view);
