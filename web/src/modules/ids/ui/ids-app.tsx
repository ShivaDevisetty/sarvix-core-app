"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, EmptyState, Input, Select } from "@/components/ui";
import { ID_TYPES, type IdDocument, type IdType } from "@/contract/vault";
import { api, messageOf } from "@/lib/api-client";
import { LockButton, VaultGate } from "@/modules/vault/ui/gate";
import { useViewPassword } from "@/modules/vault/ui/view-prompt";
import { revealAll, vaultStatus } from "@/modules/vault/session";
import { openDoc, type DocRow } from "../ops";
import { typeLabel } from "../templates";
import { daysBetween, expiryState, type DocSecret } from "../types";
import { STATE_CHIP } from "./chips";
import { DocDetail } from "./doc-detail";
import { DocEditor, type EditorMode } from "./doc-editor";

export function IdsApp({ initialDoc }: { initialDoc?: string }) {
  return (
    <VaultGate module="My IDs">
      <IdsHome initialDoc={initialDoc} />
    </VaultGate>
  );
}

type Filter = "all" | "expiring" | "expired" | "pending" | "archived" | "trash";

const today = () => new Date().toISOString().slice(0, 10);


function useDocs() {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const reload = useCallback(async () => {
    try {
      const { documents } = await api<{ documents: IdDocument[] }>("/api/v1/ids");
      setDocs(await Promise.all(documents.map((d) => openDoc(d).catch(() => ({ ...d, browse: { info: {}, holder: "Unreadable" } })))));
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
  return { docs, loading, error, reload };
}

function IdsHome({ initialDoc }: { initialDoc?: string }) {
  const router = useRouter();
  const askView = useViewPassword();
  const { docs, loading, error, reload } = useDocs();
  const [filter, setFilter] = useState<Filter>("all");
  const [type, setType] = useState<IdType | "">("");
  const [member, setMember] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"expiry" | "name" | "updated">("expiry");
  const [selected, setSelected] = useState<string | undefined>(initialDoc);
  const [editing, setEditing] = useState<EditorMode | null>(null);
  const [exportError, setExportError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const warn = vaultStatus()?.settings.idWarningDays ?? 90;
  const now = today();

  const live = docs.filter((d) => !d.deletedAt && d.status !== "archived" && d.status !== "renewed");
  const counts = {
    active: live.length,
    expiring: live.filter((d) => expiryState(d, warn, now) === "expiring").length,
    expired: live.filter((d) => expiryState(d, warn, now) === "expired").length,
    pending: live.filter((d) => d.status === "renewal_pending").length,
  };
  const next = live
    .filter((d) => d.expiryDate && !d.lifetime && d.expiryDate >= now)
    .sort((a, b) => a.expiryDate!.localeCompare(b.expiryDate!))[0];
  const members = [...new Set(docs.map((d) => d.browse.member).filter(Boolean) as string[])].sort();

  const visible = (() => {
    const term = q.trim().toLowerCase();
    const list = docs.filter((d) => {
      if (filter === "trash") return d.deletedAt !== null;
      if (d.deletedAt) return false;
      if (filter === "archived") return d.status === "archived" || d.status === "renewed";
      if (d.status === "archived" || d.status === "renewed") return false;
      if (filter === "expiring" && expiryState(d, warn, now) !== "expiring") return false;
      if (filter === "expired" && expiryState(d, warn, now) !== "expired") return false;
      if (filter === "pending" && d.status !== "renewal_pending") return false;
      if (type && d.type !== type) return false;
      if (member && d.browse.member !== member) return false;
      if (term && ![d.label, d.browse.holder, d.browse.member, d.browse.authority, d.country, typeLabel(d.type)].some((v) => v?.toLowerCase().includes(term))) return false;
      return true;
    });
    const by = {
      expiry: (a: DocRow, b: DocRow) => (a.expiryDate ?? "9999").localeCompare(b.expiryDate ?? "9999"),
      name: (a: DocRow, b: DocRow) => a.label.localeCompare(b.label),
      updated: (a: DocRow, b: DocRow) => b.updatedAt.localeCompare(a.updatedAt),
    };
    return list.sort(by[sort]);
  })();

  const select = (id?: string) => {
    setNotice(undefined);
    setSelected(id);
    setEditing(null);
    router.replace(id ? `/ids?doc=${id}` : "/ids", { scroll: false });
  };

  const exportCsv = async (full: boolean) => {
    setExportError(undefined);
    let numbers = new Map<string, string>();
    if (full) {
      const got = await askView("Enter your view password to export full document numbers. The file will not be encrypted.", async (pw) => {
        const all = await revealAll(pw, "export", true);
        all.viewWrapKey.fill(0);
        return new Map(all.documents.map((d) => [d.id, (d.secret as DocSecret).number ?? ""]));
      }).catch((e) => setExportError(messageOf(e)));
      if (!got) return;
      numbers = got;
    }
    const cell = (v: string | null | undefined) => {
      const s = (v ?? "").replace(/"/g, '""');
      return /^[=+\-@\t\r]/.test(s) ? `"'${s}"` : `"${s}"`;
    };
    const header = ["Type", "Country", "Label", "Holder", "Family member", "Authority", full ? "Number" : "Number (masked)", "Issued", "Expires", "Status"];
    const lines = docs
      .filter((d) => !d.deletedAt)
      .map((d) =>
        [typeLabel(d.type), d.country, d.label, d.browse.holder, d.browse.member, d.browse.authority, full ? numbers.get(d.id) : d.browse.numberHint, d.issueDate, d.lifetime ? "No expiry" : d.expiryDate, d.status]
          .map(cell)
          .join(","),
      );
    const blob = new Blob([[header.map(cell).join(","), ...lines].join("\r\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `my-ids-${now}${full ? "-full" : ""}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    void api("/api/v1/vault/events", { method: "POST", body: { kind: "export", detail: full ? "My IDs with numbers" : "My IDs masked" } }).catch(() => undefined);
  };

  const current = docs.find((d) => d.id === selected);

  const tab = (id: Filter, label: string, n?: number) => (
    <button
      key={id}
      type="button"
      onClick={() => setFilter(id)}
      className={`whitespace-nowrap rounded-full border px-3 py-1 text-sm ${filter === id ? "border-primary bg-primary/10 font-medium" : "border-border hover:bg-surface-raised"}`}
    >
      {label}
      {n ? ` (${n})` : ""}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">My IDs</h1>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => (setSelected(undefined), setEditing({ kind: "new" }))}>+ Add document</Button>
          <Button variant="secondary" onClick={() => (setSelected(undefined), setEditing({ kind: "new", scan: true }))}>
            📷 Scan
          </Button>
          <LockButton />
        </div>
      </header>

      <section aria-label="Summary" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {(
          [
            ["Active", counts.active, "all"],
            ["Expiring", counts.expiring, "expiring"],
            ["Expired", counts.expired, "expired"],
            ["Renewal pending", counts.pending, "pending"],
          ] as const
        ).map(([label, n, f]) => (
          <button key={label} type="button" onClick={() => setFilter(f)} className="rounded-xl border border-border bg-surface p-3 text-left hover:bg-surface-raised">
            <p className={`text-2xl font-semibold ${n && (f === "expired" || f === "expiring") ? (f === "expired" ? "text-danger" : "text-orange-600") : ""}`}>{n}</p>
            <p className="text-xs text-muted">{label}</p>
          </button>
        ))}
        <div className="col-span-2 rounded-xl border border-border bg-surface p-3 sm:col-span-1">
          {next ? (
            <>
              <p className="text-2xl font-semibold">{daysBetween(now, next.expiryDate!)} days</p>
              <p className="truncate text-xs text-muted">until {next.label} expires</p>
            </>
          ) : (
            <p className="text-sm text-muted">Nothing expiring</p>
          )}
        </div>
      </section>

      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,24rem)_1fr]">
        <section className="flex min-w-0 flex-col gap-2">
          <div className="flex gap-1 overflow-x-auto pb-1">
            {tab("all", "All")}
            {tab("expiring", "Expiring", counts.expiring)}
            {tab("expired", "Expired", counts.expired)}
            {tab("pending", "Renewal pending", counts.pending)}
            {tab("archived", "Archived")}
            {tab("trash", "Trash")}
          </div>
          <Input type="search" placeholder="Search My IDs" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search My IDs" />
          <div className="grid grid-cols-3 gap-2">
            <Select value={type} onChange={(e) => setType(e.target.value as IdType | "")} aria-label="Type">
              <option value="">All types</option>
              {ID_TYPES.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </Select>
            <Select value={member} onChange={(e) => setMember(e.target.value)} aria-label="Family member">
              <option value="">Everyone</option>
              {members.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
              <option value="expiry">Expiry</option>
              <option value="name">Name</option>
              <option value="updated">Updated</option>
            </Select>
          </div>
          {loading ? (
            <p className="text-sm text-muted">Decrypting…</p>
          ) : visible.length === 0 ? (
            <EmptyState>{docs.length === 0 ? "Add your passport, licence or ID card. Scanning reads the details on this device." : "Nothing here."}</EmptyState>
          ) : (
            <ul className="flex flex-col gap-1">
              {visible.map((d) => {
                const st = expiryState(d, warn, now);
                return (
                  <li key={d.id}>
                    <button
                      type="button"
                      onClick={() => select(d.id)}
                      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left ${d.id === selected ? "border-primary bg-primary/5" : "border-border bg-surface hover:bg-surface-raised"}`}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-raised text-xs font-semibold">{d.country}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{d.label}</span>
                        <span className="block truncate text-xs text-muted">
                          {[d.browse.member ?? d.browse.holder, d.browse.numberHint].filter(Boolean).join(" · ") || typeLabel(d.type)}
                        </span>
                      </span>
                      <span className="flex flex-col items-end gap-0.5">
                        <span className={`rounded-full px-2 text-xs ${STATE_CHIP[st].className}`}>{d.status === "renewal_pending" ? "Renewing" : STATE_CHIP[st].label}</span>
                        {d.expiryDate && !d.lifetime && <span className="text-xs text-muted">{d.expiryDate}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => exportCsv(false)}>
              Export CSV (masked)
            </button>
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => exportCsv(true)}>
              Export with full numbers
            </button>
          </div>
          {exportError && <Alert tone="error">{exportError}</Alert>}
        </section>

        <section className="flex min-w-0 flex-col gap-3">
          {notice && <Alert tone="error">{notice}</Alert>}
          {editing ? (
            <DocEditor
              key={JSON.stringify(editing)}
              mode={editing}
              docs={docs}
              onCancel={() => setEditing(null)}
              onSaved={async (doc, warning) => {
                await reload();
                select(doc.id);
                setNotice(warning);
              }}
            />
          ) : current ? (
            <DocDetail
              key={current.id}
              doc={current}
              docs={docs}
              onEdit={() => setEditing({ kind: "edit", doc: current })}
              onRenew={() => setEditing({ kind: "renew", doc: current })}
              onOpen={select}
              onChanged={() => void reload()}
              onRemoved={() => (void reload(), select(undefined))}
            />
          ) : (
            <EmptyState>Choose a document. Numbers stay masked until you enter your view password.</EmptyState>
          )}
        </section>
      </div>
    </div>
  );
}
