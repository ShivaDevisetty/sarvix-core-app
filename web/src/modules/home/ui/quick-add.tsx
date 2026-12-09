"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Input } from "@/components/ui";
import { api, messageOf } from "@/lib/api-client";

/** Adds a task straight into My Day from the Home screen. */
export function QuickAddTask() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string>();
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        try {
          await api("/api/v1/tasks", { method: "POST", body: { title: title.trim(), inMyDay: true } });
          setTitle("");
          router.refresh();
        } catch (err) {
          setError(messageOf(err));
        }
      }}
    >
      <div className="flex gap-2">
        <Input aria-label="Add to My Day" placeholder="Add to My Day" value={title} onChange={(e) => setTitle(e.target.value)} className="flex-1" maxLength={300} />
        <Button type="submit" disabled={!title.trim()}>
          Add
        </Button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </form>
  );
}
