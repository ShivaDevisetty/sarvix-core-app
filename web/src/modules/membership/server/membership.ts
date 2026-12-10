import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  Entitlements,
  FEATURE_KEYS,
  FEATURES,
  type FeatureKey,
  LIMITS,
  type LimitKey,
  MEMBERSHIP_SOURCES,
  type MembershipStatus,
  PlanPrice,
  type PlanSummary,
  type PublicPlans,
} from "@/contract/membership";
import { apiError, HttpError } from "@/server/api";
import { z } from "@/contract/zod";

/**
 * Membership and entitlements (docs/adr/0017).
 * - Every account has a plan; without a membership row it is on Free.
 * - Free includes every module built so far, so nothing regresses.
 * - A feature is included only when the plan says `true` for a key in
 *   FEATURES: unknown keys, missing keys and unreadable plans fail closed.
 * - Losing a feature never hides data: reading, exporting and deleting keep
 *   working; only adding and changing are refused.
 * - Nothing is charged: checkout can't be turned on without BILLING_ENABLED=1.
 */

type Db = PrismaClient;
type PlanRow = NonNullable<Awaited<ReturnType<Db["plan"]["findUnique"]>>>;

const ALL_FEATURES = Object.fromEntries(Object.keys(FEATURES).map((k) => [k, true])) as Record<FeatureKey, boolean>;
const NO_LIMITS = Object.fromEntries(Object.keys(LIMITS).map((k) => [k, null])) as Record<LimitKey, number | null>;

export const DEFAULT_PLANS = [
  {
    key: "free",
    name: "Free",
    description: "Everything in Sarvix Core today.",
    public: true,
    sortOrder: 0,
    entitlements: { features: ALL_FEATURES, limits: NO_LIMITS },
  },
  {
    key: "premium",
    name: "Premium",
    description: "Coming later. Paid features will be listed here once they are ready.",
    public: true,
    sortOrder: 10,
    entitlements: { features: ALL_FEATURES, limits: NO_LIMITS },
  },
];

export const billingEnabled = () => process.env.BILLING_ENABLED === "1";

// --- Plans (cached briefly; admins' changes clear the cache) -------------------------

let planCache: { at: number; plans: PlanRow[] } | null = null;
const PLAN_TTL_MS = 30_000;

export function invalidatePlans() {
  planCache = null;
}

/** Creates the default plans if they are missing; never overwrites an admin's edits. */
export async function ensureDefaultPlans(db: Db) {
  for (const p of DEFAULT_PLANS) {
    await db.plan.upsert({ where: { key: p.key }, create: { ...p, prices: [] }, update: {} });
  }
}

/**
 * Built-in plans saved before a feature existed don't mention it, and a
 * missing key is refused. Such features are added to the built-in plans as
 * included; a feature an admin turned off (saved as false) stays off.
 */
async function addNewFeatures(db: Db, plans: PlanRow[]) {
  let changed = false;
  for (const plan of plans) {
    if (!DEFAULT_PLANS.some((d) => d.key === plan.key)) continue;
    const parsed = Entitlements.safeParse(plan.entitlements);
    if (!parsed.success) continue;
    const missing = FEATURE_KEYS.filter((k) => !(k in parsed.data.features));
    if (missing.length === 0) continue;
    const features = { ...parsed.data.features, ...Object.fromEntries(missing.map((k) => [k, true])) };
    await db.plan.update({ where: { key: plan.key }, data: { entitlements: { ...parsed.data, features } } });
    changed = true;
  }
  return changed;
}

export async function allPlans(db: Db): Promise<PlanRow[]> {
  if (planCache && Date.now() - planCache.at < PLAN_TTL_MS) return planCache.plans;
  let plans = await db.plan.findMany({ orderBy: [{ sortOrder: "asc" }, { key: "asc" }] });
  if (!plans.some((p) => p.key === "free")) {
    await ensureDefaultPlans(db);
    plans = await db.plan.findMany({ orderBy: [{ sortOrder: "asc" }, { key: "asc" }] });
  }
  if (await addNewFeatures(db, plans)) plans = await db.plan.findMany({ orderBy: [{ sortOrder: "asc" }, { key: "asc" }] });
  planCache = { at: Date.now(), plans };
  return plans;
}

/** A plan's entitlements; an unreadable plan includes nothing. */
export function entitlementsOf(plan: Pick<PlanRow, "entitlements"> | undefined): Entitlements {
  const parsed = Entitlements.safeParse(plan?.entitlements);
  return parsed.success ? parsed.data : { features: {}, limits: {} };
}

export const pricesOf = (plan: Pick<PlanRow, "prices">) => z.array(PlanPrice).catch([]).parse(plan.prices);

export function summarise(plan: PlanRow): PlanSummary {
  const e = entitlementsOf(plan);
  return {
    key: plan.key,
    name: plan.name,
    description: plan.description,
    prices: pricesOf(plan),
    features: (Object.keys(FEATURES) as FeatureKey[]).map((key) => ({ key, label: FEATURES[key], included: e.features[key] === true })),
    limits: (Object.keys(LIMITS) as LimitKey[]).map((key) => ({ key, label: LIMITS[key], value: e.limits[key] ?? null })),
  };
}

/** Whether `key` is included. Unknown keys are never included. */
export function hasFeature(e: Entitlements, key: string): boolean {
  if (!(key in FEATURES)) return false;
  return e.features[key as FeatureKey] === true;
}

// --- A person's membership ---------------------------------------------------------------

async function notify(db: Db, userId: string, title: string, body: string) {
  await db.notification.create({ data: { userId, kind: "system", title, body, link: "/settings/membership" } });
}

/** The current membership; one that has ended returns to Free (and says so once). */
export async function membershipOf(db: Db, userId: string, now = new Date()) {
  const row = await db.userMembership.findUnique({ where: { userId } });
  if (row?.endsAt && row.endsAt <= now && row.planKey !== "free") {
    await db.userMembership.update({ where: { userId }, data: { planKey: "free", source: "free", endsAt: null, grantedBy: null, note: null } });
    await db.membershipEvent.create({ data: { userId, kind: "expired", planKey: row.planKey, source: row.source } });
    await notify(db, userId, "Your membership has ended", "You're back on Free. Everything you added is still here.");
    return { planKey: "free", source: "free" as const, startsAt: row.startsAt, endsAt: null };
  }
  return row
    ? { planKey: row.planKey, source: row.source as (typeof MEMBERSHIP_SOURCES)[number], startsAt: row.startsAt, endsAt: row.endsAt }
    : { planKey: "free", source: "free" as const, startsAt: null, endsAt: null };
}

export async function entitlementsFor(db: Db, userId: string) {
  const m = await membershipOf(db, userId);
  const plans = await allPlans(db);
  const plan = plans.find((p) => p.key === m.planKey) ?? plans.find((p) => p.key === "free");
  return { membership: m, plan: plan!, entitlements: entitlementsOf(plan) };
}

/** Throws 403 unless the person's plan includes `key`. */
export async function requireFeature(db: Db, userId: string, key: string) {
  const { entitlements } = await entitlementsFor(db, userId);
  if (!hasFeature(entitlements, key)) {
    const label = FEATURES[key as FeatureKey] ?? "This feature";
    throw new HttpError(403, "feature_unavailable", `${label} isn't included in your plan. What you already added stays readable and can be exported or deleted.`);
  }
}

// --- The gate in front of every signed-in API route ---------------------------------------

const PATH_FEATURES: Array<[RegExp, FeatureKey]> = [
  [/^\/api\/v1\/calendars\/google(\/|$)/, "calendar.google_sync"],
  [/^\/api\/v1\/fitness\/health(\/|$)/, "fitness.health_sync"],
  [/^\/api\/v1\/notes(\/|$)/, "notes"],
  [/^\/api\/v1\/tasks(\/|$)/, "todo"],
  [/^\/api\/v1\/(events|calendars)(\/|$)/, "calendar"],
  [/^\/api\/v1\/(files|storage)(\/|$)/, "files"],
  [/^\/api\/v1\/vault(\/|$)/, "vault"],
  [/^\/api\/v1\/ids(\/|$)/, "ids"],
  [/^\/api\/v1\/fitness(\/|$)/, "fitness"],
  [/^\/api\/v1\/travel(\/|$)/, "travel"],
  [/^\/api\/v1\/journey(\/|$)/, "journey"],
  [/^\/api\/v1\/cashflow(\/|$)/, "cashflow"],
  [/^\/api\/v1\/wealth(\/|$)/, "wealth"],
];

/** POSTs that only read (opening the Vault, revealing, exporting, searching). */
const READ_POSTS = /\/(unlock|reveal|reveal-all|verify-view|export|search|disconnect|run|preview|plan|afford)(\/|$)/;

export const featureForPath = (pathname: string) => PATH_FEATURES.find(([re]) => re.test(pathname))?.[1] ?? null;

const LIMITED_CREATES: Array<[RegExp, LimitKey, (db: Db, userId: string) => Promise<number>]> = [
  [/^\/api\/v1\/files\/uploads$/, "files.count", (db, userId) => db.storedFile.count({ where: { userId } })],
  [/^\/api\/v1\/vault\/items$/, "vault.items", (db, userId) => db.vaultItem.count({ where: { userId } })],
];

/**
 * Checked by authedRoute before the handler: disabled accounts are refused,
 * and adding or changing data needs the feature in the person's plan.
 * Returns an error Response, or null to go on.
 */
export async function accessGate(db: Db, userId: string, pathname: string, method: string): Promise<Response | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { disabledAt: true } });
  if (!user || user.disabledAt) return apiError(403, "account_disabled", "This account has been turned off. Contact support.");
  const write = method !== "GET" && method !== "HEAD" && method !== "DELETE" && !READ_POSTS.test(pathname);
  if (!write) return null;
  const feature = featureForPath(pathname);
  if (!feature) return null;
  const { entitlements } = await entitlementsFor(db, userId);
  if (!hasFeature(entitlements, feature)) {
    return apiError(403, "feature_unavailable", `${FEATURES[feature]} isn't included in your plan. What you already added stays readable and can be exported or deleted.`);
  }
  if (method === "POST") {
    for (const [re, key, count] of LIMITED_CREATES) {
      const limit = entitlements.limits[key];
      if (re.test(pathname) && limit !== null && limit !== undefined && (await count(db, userId)) >= limit) {
        return apiError(403, "limit_reached", `Your plan allows ${limit} ${LIMITS[key].toLowerCase()}.`);
      }
    }
  }
  return null;
}

// --- Customer endpoints -------------------------------------------------------------------

export async function appConfig(db: Db) {
  return (await db.appConfig.findUnique({ where: { key: "main" } })) ?? { key: "main", registration: null, checkoutEnabled: false, announcement: null, updatedAt: new Date(0) };
}

export const checkoutOn = (config: { checkoutEnabled: boolean }) => config.checkoutEnabled && billingEnabled();

export async function publicPlans(db: Db, now = new Date()): Promise<PublicPlans> {
  const [plans, config, promotions] = await Promise.all([
    allPlans(db),
    appConfig(db),
    db.promotion.findMany({ where: { active: true }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  return {
    plans: plans.filter((p) => p.public).map(summarise),
    checkoutEnabled: checkoutOn(config),
    promotions: promotions.filter((p) => (!p.startsAt || p.startsAt <= now) && (!p.endsAt || p.endsAt > now)).map((p) => ({ id: p.id, title: p.title, body: p.body })),
  };
}

export async function membershipStatus(db: Db, userId: string): Promise<MembershipStatus> {
  const { membership, plan, entitlements } = await entitlementsFor(db, userId);
  const config = await appConfig(db);
  const usage = await Promise.all(
    LIMITED_CREATES.map(async ([, key, count]) => ({ key, label: LIMITS[key], used: await count(db, userId), limit: entitlements.limits[key] ?? null })),
  );
  return {
    plan: summarise(plan),
    source: membership.source,
    startsAt: membership.startsAt?.toISOString() ?? null,
    endsAt: membership.endsAt?.toISOString() ?? null,
    usage,
    checkoutEnabled: checkoutOn(config),
    billingHistory: [],
    announcement: config.announcement,
  };
}

/** The plan picked on the preview before sign-up, or later in Settings. */
export async function choosePlan(db: Db, userId: string, key: string) {
  const plans = await allPlans(db);
  const plan = plans.find((p) => p.key === key && p.public);
  if (!plan) throw new HttpError(404, "not_found", "That plan doesn't exist");
  if (plan.key !== "free") {
    if (!checkoutOn(await appConfig(db))) throw new HttpError(409, "checkout_unavailable", "Paid plans are coming soon. You can keep using Free in the meantime.");
    throw new HttpError(501, "checkout_unavailable", "Checkout isn't available yet.");
  }
  const current = await db.userMembership.findUnique({ where: { userId } });
  // Choosing Free never cuts short a trial or complimentary membership.
  if (current && current.planKey !== "free") return membershipStatus(db, userId);
  await db.userMembership.upsert({ where: { userId }, create: { userId, planKey: "free", source: "free" }, update: {} });
  await db.membershipEvent.create({ data: { userId, kind: "chosen", planKey: "free", source: "free" } });
  return membershipStatus(db, userId);
}

// --- Granting (admins) -------------------------------------------------------------------

export async function grantMembership(
  db: Db,
  userId: string,
  input: { plan: string; source: "trial" | "complimentary"; endsAt?: string | null; note?: string },
  actorId: string,
) {
  const plans = await allPlans(db);
  const plan = plans.find((p) => p.key === input.plan);
  if (!plan) throw new HttpError(400, "validation_failed", "plan: Unknown plan");
  const endsAt = input.endsAt ? new Date(input.endsAt) : null;
  if (input.source === "trial" && !endsAt) throw new HttpError(400, "validation_failed", "endsAt: A trial needs an end date");
  if (endsAt && endsAt <= new Date()) throw new HttpError(400, "validation_failed", "endsAt: Must be in the future");
  const data = { planKey: plan.key, source: input.source, startsAt: new Date(), endsAt, grantedBy: actorId, note: input.note ?? null };
  await db.userMembership.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  await db.membershipEvent.create({ data: { userId, kind: "granted", planKey: plan.key, source: input.source, endsAt, actorId, note: input.note ?? null } });
  const until = endsAt ? ` until ${endsAt.toISOString().slice(0, 10)}` : "";
  await notify(db, userId, `You have ${plan.name}${until}`, input.source === "trial" ? "Your trial has started." : "A complimentary membership was added to your account.");
}

export async function revokeMembership(db: Db, userId: string, actorId: string) {
  const current = await db.userMembership.findUnique({ where: { userId } });
  if (!current || current.planKey === "free") return;
  await db.userMembership.update({ where: { userId }, data: { planKey: "free", source: "free", endsAt: null, grantedBy: actorId, note: null } });
  await db.membershipEvent.create({ data: { userId, kind: "revoked", planKey: current.planKey, source: current.source, actorId } });
  await notify(db, userId, "Your membership changed", "You're on Free now. Everything you added is still here.");
}
