"use client";

import { useState } from "react";
import { FEATURES, LIMITS, type AdminPlan, type AdminUser, type AppConfigSchema } from "@/contract/membership";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api-client";
import { useAction, useLoad } from "@/modules/life/ui/kit";

// The admin console (docs/adr/0017): accounts, plans and settings. It never
// shows what people keep in Sarvix; the admin API has no route for it.

type Tab = "dashboard" | "users" | "plans" | "settings" | "audit";
const TABS: Array<[Tab, string]> = [
  ["dashboard", "Dashboard"],
  ["users", "Accounts"],
  ["plans", "Plans"],
  ["settings", "Settings"],
  ["audit", "Audit log"],
];

type Dashboard = { accounts: number; newLast30Days: number; disabled: number; admins: number; byPlan: Array<{ plan: string; source: string; count: number }> };

function DashboardTab() {
  const { data, error } = useLoad<Dashboard>("/api/v1/admin/dashboard");
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const tiles: Array<[string, number]> = [
    ["Accounts", data.accounts],
    ["New in 30 days", data.newLast30Days],
    ["Turned off", data.disabled],
    ["Admins", data.admins],
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-border bg-surface p-4">
            <p className="text-sm text-muted">{label}</p>
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <Card title="Memberships">
        <table className="text-sm">
          <thead>
            <tr className="text-left text-muted">
              <th className="py-1 pr-4 font-medium">Plan</th>
              <th className="py-1 pr-4 font-medium">How</th>
              <th className="py-1 text-right font-medium">Accounts</th>
            </tr>
          </thead>
          <tbody>
            {data.byPlan.map((b) => (
              <tr key={`${b.plan}-${b.source}`}>
                <td className="py-1 pr-4">{b.plan}</td>
                <td className="py-1 pr-4">{b.source}</td>
                <td className="py-1 text-right tabular-nums">{b.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function UserRow({ user, plans, onChanged }: { user: AdminUser; plans: AdminPlan[]; onChanged: () => void }) {
  const action = useAction();
  const [grant, setGrant] = useState<{ plan: string; source: "trial" | "complimentary"; endsAt: string } | null>(null);
  const run = (fn: () => Promise<unknown>) => action.run(fn).then((r) => r !== undefined && onChanged());
  return (
    <li data-testid={`admin-user-${user.id}`} className="flex flex-col gap-2 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium break-all">{user.email}</p>
        <p className="text-xs text-muted">
          {user.role === "admin" ? "Admin · " : ""}
          {user.plan} ({user.source}){user.endsAt ? ` until ${user.endsAt.slice(0, 10)}` : ""} · {user.status === "disabled" ? "Turned off" : "Active"} · joined {user.createdAt.slice(0, 10)}
        </p>
      </div>
      {action.error && <Alert tone="error">{action.error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setGrant(grant ? null : { plan: plans.find((p) => p.key !== "free")?.key ?? "free", source: "trial", endsAt: "" })}>
          Grant membership
        </Button>
        {user.plan !== "free" && (
          <Button variant="secondary" disabled={action.busy} onClick={() => run(() => api(`/api/v1/admin/users/${user.id}/membership`, { method: "DELETE" }))}>
            Return to Free
          </Button>
        )}
        <Button variant="secondary" disabled={action.busy} onClick={() => run(() => api(`/api/v1/admin/users/${user.id}/sessions`, { method: "DELETE" }))}>
          Sign out everywhere
        </Button>
        <Button
          variant={user.status === "disabled" ? "secondary" : "danger"}
          disabled={action.busy}
          onClick={() => {
            if (user.status === "active" && !window.confirm(`Turn off sign-in for ${user.email}? They are signed out everywhere.`)) return;
            void run(() => api(`/api/v1/admin/users/${user.id}/status`, { method: "PUT", body: { disabled: user.status === "active" } }));
          }}
        >
          {user.status === "disabled" ? "Turn sign-in on" : "Turn sign-in off"}
        </Button>
      </div>
      {grant && (
        <form
          className="grid gap-2 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() =>
              api(`/api/v1/admin/users/${user.id}/membership`, {
                method: "PUT",
                body: { plan: grant.plan, source: grant.source, endsAt: grant.endsAt ? new Date(`${grant.endsAt}T23:59:59`).toISOString() : null },
              }),
            ).then(() => setGrant(null));
          }}
        >
          <Field label="Plan">
            <Select value={grant.plan} onChange={(e) => setGrant({ ...grant, plan: e.target.value })}>
              {plans.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Kind">
            <Select value={grant.source} onChange={(e) => setGrant({ ...grant, source: e.target.value as "trial" | "complimentary" })}>
              <option value="trial">Trial</option>
              <option value="complimentary">Complimentary</option>
            </Select>
          </Field>
          <Field label="Ends" hint={grant.source === "trial" ? "Required" : "Optional"}>
            <Input type="date" value={grant.endsAt} onChange={(e) => setGrant({ ...grant, endsAt: e.target.value })} />
          </Field>
          <div className="flex items-end">
            <Button type="submit" disabled={action.busy}>
              Grant
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

function UsersTab() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, reload } = useLoad<{ users: AdminUser[]; nextCursor: string | null }>(`/api/v1/admin/users${search ? `?q=${encodeURIComponent(search)}` : ""}`);
  const plans = useLoad<{ plans: AdminPlan[] }>("/api/v1/admin/plans");
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <Input aria-label="Search by email" placeholder="Search by email" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>
      {error && <Alert tone="error">{error}</Alert>}
      <ul className="flex flex-col gap-2">
        {data?.users.map((u) => (
          <UserRow key={u.id} user={u} plans={plans.data?.plans ?? []} onChanged={() => void reload()} />
        ))}
      </ul>
      {data && data.users.length === 0 && <p className="text-sm text-muted">No accounts match.</p>}
    </div>
  );
}

function PlanEditor({ plan, onSaved }: { plan: AdminPlan; onSaved: () => void }) {
  const [draft, setDraft] = useState(plan);
  const action = useAction();
  return (
    <Card title={plan.name} description={`Key: ${plan.key}`}>
      {action.error && <Alert tone="error">{action.error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field label="Order">
          <Input type="number" value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label="Description">
        <Textarea value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={draft.public} disabled={plan.key === "free"} onChange={(e) => setDraft({ ...draft, public: e.target.checked })} />
        Shown to customers
      </label>
      <fieldset className="grid gap-1 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-medium">Features</legend>
        {(Object.keys(FEATURES) as Array<keyof typeof FEATURES>).map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.entitlements.features[k] === true}
              onChange={(e) => setDraft({ ...draft, entitlements: { ...draft.entitlements, features: { ...draft.entitlements.features, [k]: e.target.checked } } })}
            />
            {FEATURES[k]}
          </label>
        ))}
      </fieldset>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-medium">Limits (empty means no limit)</legend>
        {(Object.keys(LIMITS) as Array<keyof typeof LIMITS>).map((k) => (
          <Field key={k} label={LIMITS[k]}>
            <Input
              type="number"
              min={0}
              value={draft.entitlements.limits[k] ?? ""}
              onChange={(e) =>
                setDraft({ ...draft, entitlements: { ...draft.entitlements, limits: { ...draft.entitlements.limits, [k]: e.target.value === "" ? null : Number(e.target.value) } } })
              }
            />
          </Field>
        ))}
      </fieldset>
      <p className="text-sm text-muted">Prices are for display only; nothing is charged.</p>
      <div>
        <Button
          disabled={action.busy}
          onClick={() =>
            action
              .run(() =>
                api(`/api/v1/admin/plans/${plan.key}`, {
                  method: "PATCH",
                  body: { name: draft.name, description: draft.description, public: draft.public, sortOrder: draft.sortOrder, entitlements: draft.entitlements },
                }),
              )
              .then((r) => r !== undefined && onSaved())
          }
        >
          Save {plan.name}
        </Button>
      </div>
    </Card>
  );
}

function PlansTab() {
  const { data, error, reload } = useLoad<{ plans: AdminPlan[] }>("/api/v1/admin/plans");
  if (error) return <Alert tone="error">{error}</Alert>;
  return (
    <div className="flex flex-col gap-4">
      {data?.plans.map((p) => (
        <PlanEditor key={`${p.key}-${JSON.stringify(p)}`} plan={p} onSaved={() => void reload()} />
      ))}
    </div>
  );
}

type Promotion = { id: string; title: string; body: string; startsAt: string | null; endsAt: string | null; active: boolean };

function SettingsTab() {
  const config = useLoad<AppConfigSchema>("/api/v1/admin/config");
  const promos = useLoad<{ promotions: Promotion[] }>("/api/v1/admin/promotions");
  const action = useAction();
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [promo, setPromo] = useState({ title: "", body: "" });
  const c = config.data;
  const patch = (body: Partial<AppConfigSchema>) =>
    action.run(() => api<AppConfigSchema>("/api/v1/admin/config", { method: "PATCH", body })).then((r) => r && typeof r === "object" && config.setData(r));
  if (config.error) return <Alert tone="error">{config.error}</Alert>;
  if (!c) return <p className="text-sm text-muted">Loading…</p>;
  return (
    <div className="flex flex-col gap-4">
      {action.error && <Alert tone="error">{action.error}</Alert>}
      <Card title="Registration" description={`In effect now: ${c.effectiveRegistration}`}>
        <Select
          aria-label="Registration"
          value={c.registration ?? ""}
          onChange={(e) => void patch({ registration: (e.target.value || null) as AppConfigSchema["registration"] })}
        >
          <option value="">Follow the server setting</option>
          <option value="open">Open: anyone can sign up</option>
          <option value="invite">Invitation only</option>
          <option value="closed">Closed</option>
        </Select>
      </Card>
      <Card title="Checkout" description={c.billingAvailable ? "Billing is enabled on the server." : "Billing isn't enabled on the server (BILLING_ENABLED), so checkout stays off."}>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={c.checkoutEnabled} disabled={!c.billingAvailable || action.busy} onChange={(e) => void patch({ checkoutEnabled: e.target.checked })} />
          Allow paid plans to be bought
        </label>
      </Card>
      <Card title="Announcement" description="Shown on everyone's Membership page.">
        <Textarea value={announcement ?? c.announcement ?? ""} onChange={(e) => setAnnouncement(e.target.value)} />
        <div>
          <Button disabled={action.busy || announcement === null} onClick={() => void patch({ announcement: announcement ?? null }).then(() => setAnnouncement(null))}>
            Save announcement
          </Button>
        </div>
      </Card>
      <Card title="Promotions" description="Display only, on the plan comparison.">
        <ul className="flex flex-col gap-2">
          {promos.data?.promotions.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2 text-sm">
              <span>
                <strong>{p.title}</strong> {p.body} {p.active ? "" : "(off)"}
              </span>
              <span className="flex gap-1">
                <Button variant="ghost" onClick={() => void action.run(() => api(`/api/v1/admin/promotions/${p.id}`, { method: "PATCH", body: { active: !p.active } })).then(() => promos.reload())}>
                  {p.active ? "Turn off" : "Turn on"}
                </Button>
                <Button variant="ghost" onClick={() => void action.run(() => api(`/api/v1/admin/promotions/${p.id}`, { method: "DELETE" })).then(() => promos.reload())}>
                  Remove
                </Button>
              </span>
            </li>
          ))}
        </ul>
        <form
          className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(() => api("/api/v1/admin/promotions", { method: "POST", body: { ...promo, active: true } })).then((r) => {
              if (r !== undefined) setPromo({ title: "", body: "" });
              return promos.reload();
            });
          }}
        >
          <Input aria-label="Promotion title" placeholder="Title" value={promo.title} onChange={(e) => setPromo({ ...promo, title: e.target.value })} />
          <Input aria-label="Promotion text" placeholder="Text" value={promo.body} onChange={(e) => setPromo({ ...promo, body: e.target.value })} />
          <Button type="submit" disabled={!promo.title.trim() || action.busy}>
            Add
          </Button>
        </form>
      </Card>
    </div>
  );
}

function AuditTab() {
  const { data, error } = useLoad<{ entries: Array<{ id: string; adminEmail: string; action: string; targetUserId: string | null; createdAt: string; details: Record<string, unknown> }> }>(
    "/api/v1/admin/audit",
  );
  if (error) return <Alert tone="error">{error}</Alert>;
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {data?.entries.map((e) => (
        <li key={e.id} className="rounded-lg border border-border px-3 py-2">
          <span className="text-muted">{new Date(e.createdAt).toLocaleString()}</span> · {e.adminEmail} · <strong>{e.action}</strong>
          {e.targetUserId ? ` · account ${e.targetUserId}` : ""}
        </li>
      ))}
      {data?.entries.length === 0 && <li className="text-muted">Nothing yet.</li>}
    </ul>
  );
}

export function AdminConsole() {
  const [tab, setTab] = useState<Tab>("dashboard");
  return (
    <div className="flex flex-col gap-4">
      <nav className="flex flex-wrap gap-1" aria-label="Admin sections">
        {TABS.map(([key, label]) => (
          <Button key={key} variant={tab === key ? "primary" : "ghost"} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>
            {label}
          </Button>
        ))}
      </nav>
      {tab === "dashboard" && <DashboardTab />}
      {tab === "users" && <UsersTab />}
      {tab === "plans" && <PlansTab />}
      {tab === "settings" && <SettingsTab />}
      {tab === "audit" && <AuditTab />}
    </div>
  );
}
