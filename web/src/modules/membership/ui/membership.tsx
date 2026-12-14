"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { MembershipStatus, PlanSummary, PublicPlans } from "@/contract/membership";
import { Alert, Button, Card } from "@/components/ui";
import { api } from "@/lib/api-client";
import { useAction, useLoad } from "@/modules/life/ui/kit";

// Membership screens (docs/adr/0017). Nothing is charged: paid plans show
// "coming soon" until checkout is enabled on the server and by an admin.

const PENDING_KEY = "sarvix-plan";
const SEEN_KEY = "sarvix-plans-seen";

const price = (p: PlanSummary) => {
  const first = p.prices[0];
  if (!first) return p.key === "free" ? "Free" : "Price to be announced";
  const amount = new Intl.NumberFormat(undefined, { style: "currency", currency: first.currency }).format(first.amountMinor / 100);
  return `${amount} / ${first.interval}`;
};

function PlanCard({ plan, footer }: { plan: PlanSummary; footer?: React.ReactNode }) {
  return (
    <section data-testid={`plan-${plan.key}`} className="flex flex-col gap-3 card p-5">
      <header>
        <h2 className="text-lg font-semibold">{plan.name}</h2>
        <p className="text-sm text-muted">{plan.description}</p>
        <p className="mt-3 text-xl font-semibold tracking-tight">{price(plan)}</p>
      </header>
      <ul className="mb-auto flex flex-col gap-2 border-t border-border pt-4 text-sm">
        {plan.features.map((f) => (
          <li key={f.key} className={f.included ? "" : "text-muted line-through"}>
            <span aria-hidden className={f.included ? "mr-1.5 font-semibold text-success" : "mr-1.5"}>{f.included ? "✓" : "–"}</span>
            {f.label}
            <span className="sr-only">{f.included ? " (included)" : " (not included)"}</span>
          </li>
        ))}
      </ul>
      {footer}
    </section>
  );
}

/** Shown before sign-up: compare plans, then continue with Free or skip. */
export function PlanPreview() {
  const router = useRouter();
  const { data, error } = useLoad<PublicPlans>("/api/v1/plans");
  useEffect(() => {
    // Shown once: someone who has already seen it goes straight on, unless
    // they asked to compare plans again.
    try {
      if (localStorage.getItem(SEEN_KEY) && !new URLSearchParams(window.location.search).has("compare")) router.replace("/auth/sign-up");
    } catch {
      // ignore
    }
  }, [router]);
  const go = (plan: string | null) => {
    try {
      localStorage.setItem(SEEN_KEY, "1");
      if (plan) localStorage.setItem(PENDING_KEY, plan);
    } catch {
      // Private browsing: the choice just isn't remembered.
    }
    router.push("/auth/sign-up");
  };
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="text-sm text-muted">Loading plans…</p>;
  return (
    <div className="flex flex-col gap-4">
      {data.promotions.map((p) => (
        <Alert key={p.id}>
          <strong>{p.title}</strong> {p.body}
        </Alert>
      ))}
      <div className="grid gap-4 sm:grid-cols-2">
        {data.plans.map((plan) => (
          <PlanCard
            key={plan.key}
            plan={plan}
            footer={
              plan.key === "free" ? (
                <Button data-testid="continue-free" onClick={() => go("free")}>
                  Continue with Free
                </Button>
              ) : (
                <p className="text-sm text-muted">{data.checkoutEnabled ? "Available after you sign up." : "Paid plans are coming soon."}</p>
              )
            }
          />
        ))}
      </div>
      <div className="flex items-center gap-4 text-sm">
        <button type="button" data-testid="skip-plans" className="text-primary" onClick={() => go(null)}>
          Skip
        </button>
        <Link href="/auth/sign-in" className="text-muted">
          I already have an account
        </Link>
      </div>
    </div>
  );
}

/** Sends the plan picked on the preview once the new account exists. */
export function PendingPlan() {
  useEffect(() => {
    let plan: string | null = null;
    try {
      plan = localStorage.getItem(PENDING_KEY);
    } catch {
      return;
    }
    if (!plan) return;
    api("/api/v1/me/membership", { method: "POST", body: { plan } })
      .catch(() => undefined)
      .finally(() => {
        try {
          localStorage.removeItem(PENDING_KEY);
        } catch {
          // ignore
        }
      });
  }, []);
  return null;
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : null);

export function MembershipScreen() {
  const { data, error, loading } = useLoad<MembershipStatus>("/api/v1/me/membership");
  const [plans, setPlans] = useState<PublicPlans | null>(null);
  const action = useAction();
  useEffect(() => {
    api<PublicPlans>("/api/v1/plans").then(setPlans, () => undefined);
  }, []);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (loading || !data) return <p className="text-sm text-muted">Loading…</p>;
  const sourceText = { free: "Free plan", trial: "Trial", complimentary: "Complimentary", paid: "Paid" }[data.source];
  return (
    <div className="flex flex-col gap-4">
      {data.announcement && <Alert>{data.announcement}</Alert>}
      <Card title={`Your plan: ${data.plan.name}`} description={sourceText}>
        {data.endsAt && (
          <p data-testid="membership-ends" className="text-sm">
            Ends on {day(data.endsAt)}. After that you&apos;re back on Free and everything you added stays.
          </p>
        )}
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {data.plan.features.map((f) => (
            <li key={f.key} className={f.included ? "" : "text-muted"}>
              {f.included ? "✓" : "–"} {f.label}
            </li>
          ))}
        </ul>
        {data.usage.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {data.usage.map((u) => (
              <div key={u.key} className="contents">
                <dt className="text-muted">{u.label}</dt>
                <dd>
                  {u.used}
                  {u.limit === null ? " (no limit)" : ` of ${u.limit}`}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <p className="text-sm text-muted">If a plan change removes a feature, what you already added stays readable and can be exported or deleted.</p>
      </Card>
      <Card title="Plans">
        {!data.checkoutEnabled && <p className="text-sm">Paid plans are coming soon. Nothing is charged.</p>}
        {action.error && <Alert tone="error">{action.error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          {plans?.plans
            .filter((p) => p.key !== data.plan.key)
            .map((p) => (
              <PlanCard
                key={p.key}
                plan={p}
                footer={
                  p.key === "free" && data.source !== "free" ? null : p.key === "free" ? (
                    <Button variant="secondary" disabled={action.busy} onClick={() => action.run(() => api("/api/v1/me/membership", { method: "POST", body: { plan: "free" } }))}>
                      Choose Free
                    </Button>
                  ) : (
                    <p className="text-sm text-muted">Coming soon</p>
                  )
                }
              />
            ))}
        </div>
      </Card>
      <Card title="Billing history">
        <p data-testid="billing-empty" className="text-sm text-muted">
          No payments yet.
        </p>
      </Card>
    </div>
  );
}
