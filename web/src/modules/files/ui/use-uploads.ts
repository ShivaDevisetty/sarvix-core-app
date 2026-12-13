"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AttachTo } from "@/contract/files";
import { messageOf } from "@/lib/api-client";
import { uploadFile, type UploadResult } from "./upload";

export type UploadItem = {
  key: string;
  name: string;
  progress: number;
  state: "uploading" | "done" | "duplicate" | "failed";
  error?: string;
};

type Target = { folderId?: string | null; attachTo?: AttachTo; allowDuplicate?: boolean };

/**
 * An upload queue with progress, retry and dismissal. Files upload two at a
 * time; `onUploaded` runs after each success so lists can refresh.
 */
export function useUploads(onUploaded: (result: UploadResult) => void) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const files = useRef(new Map<string, { file: File; target: Target }>());
  const queue = useRef<string[]>([]);
  const running = useRef(0);
  const callback = useRef(onUploaded);
  const next = useRef<() => void>(() => undefined);
  useEffect(() => {
    callback.current = onUploaded;
  });

  const patch = useCallback((key: string, change: Partial<UploadItem>) => {
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }, []);

  const pump = useCallback(() => {
    while (running.current < 2 && queue.current.length) {
      const key = queue.current.shift()!;
      const job = files.current.get(key);
      if (!job) continue;
      running.current++;
      patch(key, { state: "uploading", progress: 0, error: undefined });
      uploadFile(job.file, { ...job.target, onProgress: (progress) => patch(key, { progress }) })
        .then((result) => {
          patch(key, { state: result.kind === "duplicate" ? "duplicate" : "done", progress: 1 });
          files.current.delete(key);
          callback.current(result);
        })
        .catch((error) => patch(key, { state: "failed", error: messageOf(error) }))
        .finally(() => {
          running.current--;
          next.current();
        });
    }
  }, [patch]);
  useEffect(() => {
    next.current = pump;
  }, [pump]);

  const add = useCallback(
    (list: Iterable<File>, target: Target = {}) => {
      const added: UploadItem[] = [];
      for (const file of list) {
        const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        files.current.set(key, { file, target });
        queue.current.push(key);
        added.push({ key, name: file.name, progress: 0, state: "uploading" });
      }
      setItems((current) => [...current.filter((i) => i.state === "uploading" || i.state === "failed"), ...added]);
      pump();
    },
    [pump],
  );

  const retry = useCallback(
    (key: string) => {
      if (!files.current.has(key)) return;
      queue.current.push(key);
      patch(key, { state: "uploading", progress: 0, error: undefined });
      pump();
    },
    [patch, pump],
  );

  const dismiss = useCallback((key: string) => {
    files.current.delete(key);
    setItems((list) => list.filter((i) => i.key !== key));
  }, []);

  return { items, add, retry, dismiss };
}
