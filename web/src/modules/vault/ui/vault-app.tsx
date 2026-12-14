"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Alert, Button, EmptyState, Input, Select } from "@/components/ui";
import { VAULT_CATEGORIES, type VaultCategory } from "@/contract/vault";
import { CATEGORY_TEMPLATES, hostOf } from "../items";
import { LockButton, VaultGate } from "./gate";
import { ItemDetail } from "./item-detail";
import { ItemEditor } from "./item-editor";
import { SecurityCenter } from "./security";
import { VaultSettingsPanel } from "./settings";
import { BackupPanel, ImportPanel } from "./transfer";
import { useVaultData, type Row } from "./use-vault-data";
import { GeneratorPanel } from "./generator-panel";

type View =
  | { kind: "all" }
  | { kind: "favorites" }
  | { kind: "recent" }
  | { kind: "review" }
  | { kind: "category"; category: VaultCategory }
  | { kind: "collection"; id: string }
  | { kind: "tag"; tag: string }
  | { kind: "archived" }
  | { kind: "trash" };

type Panel = "items" | "security" | "generator" | "import" | "backup" | "settings";

export function VaultApp({ initialItem, initialPanel }: { initialItem?: string; initialPanel?: string }) {
  return (
    <VaultGate>
      <VaultHome initialItem={initialItem} initialPanel={initialPanel} />
    </VaultGate>
  );
}

const PANELS: { id: Panel; label: string }[] = [
  { id: "items", label: "Items" },
  { id: "security", label: "Security check" },
  { id: "generator", label: "Generator" },
  { id: "import", label: "Import" },
  { id: "backup", label: "Backup" },
  { id: "settings", label: "Settings" },
];

function panelFrom(value: string | undefined): Panel {
  if (value === "security" || value === "backup" || value === "settings" || value === "import" || value === "generator") return value;
  if (value === "activity") return "settings";
  return "items";
}

function VaultHome({ initialItem, initialPanel }: { initialItem?: string; initialPanel?: string }) {
  const router = useRouter();
  const data = useVaultData();
  const [panel, setPanel] = useState<Panel>(panelFrom(initialPanel));
  const [view, setView] = useState<View>({ kind: "all" });
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"name" | "updated" | "created">("name");
  const [selected, setSelected] = useState<string | undefined>(initialItem);
  const [editing, setEditing] = useState<{ id?: string; category?: VaultCategory } | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const tags = useMemo(() => [...new Set(data.rows.flatMap((r) => r.browse.tags))].sort(), [data.rows]);

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    let list = data.rows.filter((r) => {
      if (view.kind === "trash") return r.deletedAt !== null;
      if (r.deletedAt) return false;
      if (view.kind === "archived") return r.archived;
      if (r.archived) return false;
      switch (view.kind) {
        case "favorites":
          return r.favorite;
        case "recent":
          return r.lastOpenedAt !== null;
        case "review":
          return r.reviewAt !== null && r.reviewAt <= today;
        case "category":
          return r.category === view.category;
        case "collection":
          return r.collectionId === view.id;
        case "tag":
          return r.browse.tags.includes(view.tag);
        default:
          return true;
      }
    });
    if (term) {
      list = list.filter((r) =>
        [r.browse.title, r.browse.username, r.browse.url, hostOf(r.browse.url), ...r.browse.tags, ...Object.values(r.browse.info)].some((v) => v?.toLowerCase().includes(term)),
      );
    }
    const by: Record<typeof sort, (a: Row, b: Row) => number> = {
      name: (a, b) => a.browse.title.localeCompare(b.browse.title),
      updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    };
    if (view.kind === "recent") return [...list].sort((a, b) => (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? "")).slice(0, 30);
    return [...list].sort(by[sort]);
  }, [data.rows, view, q, sort, today]);

  const select = (id: string | undefined) => {
    setSelected(id);
    setEditing(null);
    router.replace(id ? `/vault?item=${id}` : "/vault", { scroll: false });
  };

  const current = data.rows.find((r) => r.id === selected);
  const dueCount = data.rows.filter((r) => !r.deletedAt && !r.archived && r.reviewAt && r.reviewAt <= today).length;

  const nav = (label: string, v: View, count?: number) => (
    <button
      key={label}
      type="button"
      onClick={() => {
        setView(v);
        setPanel("items");
      }}
      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-raised ${
        panel === "items" && JSON.stringify(view) === JSON.stringify(v) ? "bg-surface-raised font-medium" : ""
      }`}
    >
      <span className="truncate">{label}</span>
      {count !== undefined && count > 0 && <span className="text-xs text-muted">{count}</span>}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Vault</h1>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              setPanel("items");
              setEditing({ category: view.kind === "category" ? view.category : "login" });
              setSelected(undefined);
            }}
          >
            + New item
          </Button>
          <LockButton />
        </div>
      </header>

      <nav className="flex gap-1 overflow-x-auto border-b border-border" aria-label="Vault sections">
        {PANELS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPanel(p.id)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm ${panel === p.id ? "border-primary font-medium" : "border-transparent text-muted hover:text-text"}`}
          >
            {p.label}
          </button>
        ))}
      </nav>

      {data.error && <Alert tone="error">{data.error}</Alert>}

      {panel === "security" && <SecurityCenter rows={data.rows} onOpen={(id) => (setPanel("items"), select(id))} />}
      {panel === "generator" && <GeneratorPanel />}
      {panel === "import" && <ImportPanel rows={data.rows} onDone={() => (void data.reload(), setPanel("items"))} />}
      {panel === "backup" && <BackupPanel rows={data.rows} collections={data.collections} onRestored={() => void data.reload()} />}
      {panel === "settings" && <VaultSettingsPanel collections={data.collections} setCollections={data.setCollections} />}

      {panel === "items" && (
        <div className="grid gap-4 md:grid-cols-[12rem_1fr] xl:grid-cols-[13rem_minmax(0,22rem)_1fr]">
          <aside className="flex flex-col gap-1">
            {nav("All items", { kind: "all" })}
            {nav("Favourites", { kind: "favorites" })}
            {nav("Recently opened", { kind: "recent" })}
            {nav("Review due", { kind: "review" }, dueCount)}
            <p className="mt-3 px-3 text-xs font-medium uppercase tracking-wide text-muted">Categories</p>
            {VAULT_CATEGORIES.filter((c) => data.rows.some((r) => r.category === c && !r.deletedAt)).map((c) =>
              nav(`${CATEGORY_TEMPLATES[c].icon} ${CATEGORY_TEMPLATES[c].label}`, { kind: "category", category: c }),
            )}
            {data.collections.length > 0 && <p className="mt-3 px-3 text-xs font-medium uppercase tracking-wide text-muted">Collections</p>}
            {data.collections.map((c) => nav(c.name, { kind: "collection", id: c.id }))}
            {tags.length > 0 && <p className="mt-3 px-3 text-xs font-medium uppercase tracking-wide text-muted">Tags</p>}
            {tags.map((t) => nav(`#${t}`, { kind: "tag", tag: t }))}
            <div className="mt-3 border-t border-border pt-2">
              {nav("Archived", { kind: "archived" })}
              {nav("Trash", { kind: "trash" })}
            </div>
          </aside>

          <section className="flex min-w-0 flex-col gap-2">
            <div className="flex gap-2">
              <Input type="search" placeholder="Search the Vault" value={q} onChange={(e) => setQ(e.target.value)} className="flex-1" aria-label="Search the Vault" />
              <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
                <option value="name">A–Z</option>
                <option value="updated">Updated</option>
                <option value="created">Added</option>
              </Select>
            </div>
            {view.kind === "trash" && <p className="text-xs text-muted">Items in Trash are deleted for good after 30 days.</p>}
            {data.loading ? (
              <p className="text-sm text-muted">Decrypting…</p>
            ) : visible.length === 0 ? (
              <EmptyState>{data.rows.length === 0 ? "Your Vault is empty. Add an item or import from another password manager." : "Nothing here."}</EmptyState>
            ) : (
              <ul className="flex flex-col gap-1">
                {visible.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => select(r.id)}
                      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left ${r.id === selected ? "border-primary bg-primary/5" : "border-border bg-surface hover:bg-surface-raised"}`}
                    >
                      <span className="text-xl" aria-hidden>
                        {CATEGORY_TEMPLATES[r.category].icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {r.favorite && <span aria-label="Favourite">★ </span>}
                          {r.browse.title}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          {r.browse.username ?? r.browse.hint ?? hostOf(r.browse.url) ?? CATEGORY_TEMPLATES[r.category].label}
                        </span>
                      </span>
                      {r.reviewAt && r.reviewAt <= today && !r.deletedAt && <span className="rounded-full bg-orange-400/15 px-2 text-xs text-orange-600">Review</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="min-w-0 md:col-span-2 xl:col-span-1">
            {editing ? (
              <ItemEditor
                key={editing.id ?? "new"}
                row={editing.id ? current : undefined}
                category={editing.category}
                collections={data.collections}
                onCancel={() => setEditing(null)}
                onSaved={async (item) => {
                  await data.upsert(item);
                  setEditing(null);
                  select(item.id);
                }}
              />
            ) : current ? (
              <ItemDetail
                key={current.id}
                row={current}
                collections={data.collections}
                onEdit={() => setEditing({ id: current.id })}
                onChanged={(item) => void data.upsert(item)}
                onRemoved={() => {
                  void data.reload();
                  select(undefined);
                }}
              />
            ) : (
              <EmptyState>Choose an item to see it. Passwords and secrets stay hidden until you enter your view password.</EmptyState>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
