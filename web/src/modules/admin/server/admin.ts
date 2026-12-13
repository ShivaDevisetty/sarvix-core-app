import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AdminPlan, AdminUser, AppConfigSchema } from "@/contract/membership";
import type { SessionUser } from "@/modules/auth/server/session";
import { registrationMode } from "@/modules/auth/server/registration";
import {
  allPlans,
  appConfig,
  billingEnabled,
  entitlementsOf,
  grantMembership,
  invalidatePlans,
  pricesOf,
  revokeMembership,
} from "@/modules/membership/server/membership";
import { HttpError, notFound } from "@/server/api";

/**
 * The admin console's server side (docs/adr/0017). Admins manage accounts,
 * plans and settings; they never see what people keep in Sarvix. Nothing in
 * this file, and no admin route, reads module data (notes, tasks, events,
 * files, Vault, IDs, Fitness, Travel, Journey); admin.test.ts checks it.
 */

type Db = PrismaClient;

const bootstrapAdmins = () =>
  new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );

export type Admin = { id: string; email: string };

/**
 * The signed-in admin. Not an admin: 404, so the console's existence isn't
 * revealed. An admin without two-step verification: 403.
 */
export async function requireAdmin(db: Db, user: Pick<SessionUser, "id">): Promise<Admin> {
  const row = await db.user.findUnique({ where: { id: user.id }, select: { id: true, email: true, role: true, twoFactorEnabled: true, disabledAt: true } });
  if (!row || row.disabledAt) throw notFound("Page");
  let admin = row.role === "admin";
  if (!admin && bootstrapAdmins().has(row.email.toLowerCase())) {
    await db.user.update({ where: { id: row.id }, data: { role: "admin" } });
    await audit(db, { id: row.id, email: row.email }, "admin.bootstrap", null, {});
    admin = true;
  }
  if (!admin) throw notFound("Page");
  if (!row.twoFactorEnabled) throw new HttpError(403, "admin_2fa_required", "Turn on two-step verification in Settings › Security to use the admin console.");
  return { id: row.id, email: row.email };
}

export async function audit(db: Db, admin: Admin, action: string, targetUserId: string | null, details: Record<string, unknown>) {
  await db.adminAuditLog.create({ data: { adminId: admin.id, adminEmail: admin.email, action, targetUserId, details: details as Prisma.InputJsonValue } });
}

// --- Dashboard and accounts ---------------------------------------------------------

export async function dashboard(db: Db) {
  const [accounts, newLast30Days, disabled, admins, memberships] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
    db.user.count({ where: { disabledAt: { not: null } } }),
    db.user.count({ where: { role: "admin" } }),
    db.userMembership.groupBy({ by: ["planKey", "source"], _count: { _all: true } }),
  ]);
  const counted = memberships.reduce((n, m) => n + m._count._all, 0);
  const byPlan = memberships.map((m) => ({ plan: m.planKey, source: m.source, count: m._count._all }));
  const free = byPlan.find((b) => b.plan === "free" && b.source === "free");
  if (free) free.count += accounts - counted;
  else if (accounts > counted) byPlan.unshift({ plan: "free", source: "free", count: accounts - counted });
  return { accounts, newLast30Days, disabled, admins, byPlan };
}

const PAGE = 50;

export async function listUsers(db: Db, q: string | null, cursor: string | null) {
  const rows = await db.user.findMany({
    where: q ? { email: { contains: q.trim().toLowerCase(), mode: "insensitive" } } : undefined,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      email: true,
      createdAt: true,
      role: true,
      disabledAt: true,
      twoFactorEnabled: true,
      membership: { select: { planKey: true, source: true, endsAt: true } },
    },
  });
  const users: AdminUser[] = rows.slice(0, PAGE).map((u) => ({
    id: u.id,
    email: u.email,
    createdAt: u.createdAt.toISOString(),
    role: u.role === "admin" ? "admin" : "user",
    status: u.disabledAt ? "disabled" : "active",
    twoFactor: u.twoFactorEnabled === true,
    plan: u.membership?.planKey ?? "free",
    source: (u.membership?.source ?? "free") as AdminUser["source"],
    endsAt: u.membership?.endsAt?.toISOString() ?? null,
  }));
  return { users, nextCursor: rows.length > PAGE ? rows[PAGE - 1]!.id : null };
}

async function target(db: Db, userId: string) {
  const row = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!row) throw notFound("Account");
  return row;
}

export async function adminGrant(db: Db, admin: Admin, userId: string, input: Parameters<typeof grantMembership>[2]) {
  await target(db, userId);
  await grantMembership(db, userId, input, admin.id);
  await audit(db, admin, "membership.grant", userId, { plan: input.plan, source: input.source, endsAt: input.endsAt ?? null });
}

export async function adminRevoke(db: Db, admin: Admin, userId: string) {
  await target(db, userId);
  await revokeMembership(db, userId, admin.id);
  await audit(db, admin, "membership.revoke", userId, {});
}

export async function revokeSessions(db: Db, admin: Admin, userId: string) {
  await target(db, userId);
  const { count } = await db.session.deleteMany({ where: { userId } });
  await audit(db, admin, "sessions.revoke", userId, { count });
  return { revoked: count };
}

export async function setDisabled(db: Db, admin: Admin, userId: string, disabled: boolean) {
  await target(db, userId);
  if (userId === admin.id) throw new HttpError(409, "self", "You can't turn off your own account here.");
  await db.user.update({ where: { id: userId }, data: { disabledAt: disabled ? new Date() : null } });
  if (disabled) await db.session.deleteMany({ where: { userId } });
  await audit(db, admin, disabled ? "account.disable" : "account.enable", userId, {});
}

// --- Plans ---------------------------------------------------------------------------------

export async function listAdminPlans(db: Db): Promise<AdminPlan[]> {
  return (await allPlans(db)).map((p) => ({
    key: p.key,
    name: p.name,
    description: p.description,
    public: p.public,
    sortOrder: p.sortOrder,
    prices: pricesOf(p),
    entitlements: entitlementsOf(p),
  }));
}

export async function updatePlan(
  db: Db,
  admin: Admin,
  key: string,
  input: Partial<Omit<AdminPlan, "key">>,
) {
  const existing = await db.plan.findUnique({ where: { key } });
  if (!existing) throw notFound("Plan");
  if (key === "free" && input.public === false) throw new HttpError(409, "free_plan", "Free must stay available.");
  await db.plan.update({
    where: { key },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.public !== undefined ? { public: input.public } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.prices !== undefined ? { prices: input.prices } : {}),
      ...(input.entitlements !== undefined ? { entitlements: input.entitlements } : {}),
    },
  });
  invalidatePlans();
  await audit(db, admin, "plan.update", null, { key, fields: Object.keys(input) });
  return (await listAdminPlans(db)).find((p) => p.key === key)!;
}

// --- Settings and promotions ---------------------------------------------------------------

export async function adminConfig(db: Db): Promise<AppConfigSchema> {
  const c = await appConfig(db);
  const registration = (c.registration as AppConfigSchema["registration"]) ?? null;
  return {
    registration,
    effectiveRegistration: registration ?? registrationMode(),
    checkoutEnabled: c.checkoutEnabled,
    billingAvailable: billingEnabled(),
    announcement: c.announcement,
  };
}

export async function updateConfig(
  db: Db,
  admin: Admin,
  input: { registration?: "open" | "invite" | "closed" | null; checkoutEnabled?: boolean; announcement?: string | null },
) {
  // A stray toggle must never start charging: billing has to be switched on
  // on the server first.
  if (input.checkoutEnabled === true && !billingEnabled()) {
    throw new HttpError(409, "billing_disabled", "Checkout can't be turned on: billing isn't enabled on the server (BILLING_ENABLED).");
  }
  const data = {
    ...(input.registration !== undefined ? { registration: input.registration } : {}),
    ...(input.checkoutEnabled !== undefined ? { checkoutEnabled: input.checkoutEnabled } : {}),
    ...(input.announcement !== undefined ? { announcement: input.announcement || null } : {}),
  };
  await db.appConfig.upsert({ where: { key: "main" }, create: { key: "main", ...data }, update: data });
  await audit(db, admin, "config.update", null, data);
  return adminConfig(db);
}

const toPromotion = (p: NonNullable<Awaited<ReturnType<Db["promotion"]["findUnique"]>>>) => ({
  id: p.id,
  title: p.title,
  body: p.body,
  startsAt: p.startsAt?.toISOString() ?? null,
  endsAt: p.endsAt?.toISOString() ?? null,
  active: p.active,
});

export async function listPromotions(db: Db) {
  return { promotions: (await db.promotion.findMany({ orderBy: { createdAt: "desc" } })).map(toPromotion) };
}

type PromotionInput = { title?: string; body?: string; startsAt?: string | null; endsAt?: string | null; active?: boolean };
const promotionData = (i: PromotionInput) => ({
  ...(i.title !== undefined ? { title: i.title } : {}),
  ...(i.body !== undefined ? { body: i.body } : {}),
  ...(i.startsAt !== undefined ? { startsAt: i.startsAt ? new Date(i.startsAt) : null } : {}),
  ...(i.endsAt !== undefined ? { endsAt: i.endsAt ? new Date(i.endsAt) : null } : {}),
  ...(i.active !== undefined ? { active: i.active } : {}),
});

export async function createPromotion(db: Db, admin: Admin, input: PromotionInput) {
  if (!input.title) throw new HttpError(400, "validation_failed", "title: Required");
  const row = await db.promotion.create({ data: { title: input.title, ...promotionData(input) } });
  await audit(db, admin, "promotion.create", null, { id: row.id, title: row.title });
  return toPromotion(row);
}

export async function updatePromotion(db: Db, admin: Admin, id: string, input: PromotionInput) {
  if (!(await db.promotion.findUnique({ where: { id } }))) throw notFound("Promotion");
  const row = await db.promotion.update({ where: { id }, data: promotionData(input) });
  await audit(db, admin, "promotion.update", null, { id, fields: Object.keys(input) });
  return toPromotion(row);
}

export async function deletePromotion(db: Db, admin: Admin, id: string) {
  await db.promotion.deleteMany({ where: { id } });
  await audit(db, admin, "promotion.delete", null, { id });
}

export async function auditLog(db: Db, cursor: string | null) {
  const rows = await db.adminAuditLog.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 101, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
  return {
    entries: rows.slice(0, 100).map((r) => ({
      id: r.id,
      adminEmail: r.adminEmail,
      action: r.action,
      targetUserId: r.targetUserId,
      details: r.details as Record<string, unknown>,
      createdAt: r.createdAt.toISOString(),
    })),
    nextCursor: rows.length > 100 ? rows[99]!.id : null,
  };
}
