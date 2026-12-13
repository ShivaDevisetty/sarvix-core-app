"use client";

import { useCallback, useEffect, useState } from "react";
import type { VaultItem } from "@/contract/vault";
import { api, messageOf } from "@/lib/api-client";
import { AAD } from "../crypto";
import type { ItemBrowse } from "../items";
import { openBrowse } from "../session";

export type Row = VaultItem & { browse: ItemBrowse };
export type Collection = { id: string; name: string };

/** Loads every item and decrypts its browse layer on the device. */
export function useVaultData() {
  const [rows, setRows] = useState<Row[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    try {
      const [{ items }, { collections: cols }] = await Promise.all([
        api<{ items: VaultItem[] }>("/api/v1/vault/items"),
        api<{ collections: { id: string; nameBlob: string }[] }>("/api/v1/vault/collections"),
      ]);
      const decrypted = await Promise.all(
        items.map(async (item) => {
          try {
            return { ...item, browse: await openBrowse<ItemBrowse>(AAD.itemBrowse(item.id), item.browseBlob) };
          } catch {
            return { ...item, browse: { title: "Unreadable item", tags: [], info: {} } as ItemBrowse };
          }
        }),
      );
      setRows(decrypted);
      setCollections(
        await Promise.all(cols.map(async (c) => ({ id: c.id, name: await openBrowse<string>(AAD.collection(c.id), c.nameBlob).catch(() => "Unreadable") }))),
      );
      setError(undefined);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void reload();
  }, [reload]);

  const upsert = useCallback(async (item: VaultItem) => {
    const browse = await openBrowse<ItemBrowse>(AAD.itemBrowse(item.id), item.browseBlob);
    setRows((list) => {
      const row = { ...item, browse };
      return list.some((r) => r.id === item.id) ? list.map((r) => (r.id === item.id ? row : r)) : [row, ...list];
    });
  }, []);

  const remove = useCallback((id: string) => setRows((list) => list.filter((r) => r.id !== id)), []);

  return { rows, collections, setCollections, loading, error, reload, upsert, remove };
}
