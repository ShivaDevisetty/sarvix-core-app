import { z } from "./zod";

// Membership, entitlements and the admin console (docs/adr/0017).

/** Every feature a plan can include. A key not listed here is refused. */
export const FEATURES = {
  notes: "Notes",
  todo: "To-Do",
  calendar: "Calendar",
  "calendar.google_sync": "Google Calendar sync",
  files: "My Files",
  vault: "Vault",
  ids: "My IDs",
  fitness: "Fitness",
  "fitness.health_sync": "Health app sync",
  travel: "Travel",
  journey: "My Journey",
  cashflow: "Cashflow",
  wealth: "Wealth",
  offline: "Offline use",
} as const;
export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];

/** Limits a plan can set; null means no limit. */
export const LIMITS = {
  "files.count": "Files",
  "vault.items": "Vault items",
} as const;
export type LimitKey = keyof typeof LIMITS;
export const LIMIT_KEYS = Object.keys(LIMITS) as LimitKey[];

export const Entitlements = z
  .object({
    features: z.partialRecord(z.enum(FEATURE_KEYS as [FeatureKey, ...FeatureKey[]]), z.boolean()),
    limits: z.partialRecord(z.enum(LIMIT_KEYS as [LimitKey, ...LimitKey[]]), z.int().min(0).nullable()),
  })
  .strict()
  .openapi("Entitlements");
export type Entitlements = z.infer<typeof Entitlements>;

export const PlanPrice = z
  .object({
    region: z.string().min(2).max(10),
    currency: z.string().length(3),
    interval: z.enum(["month", "year"]),
    amountMinor: z.int().min(0),
  })
  .strict()
  .openapi("PlanPrice");

export const PlanSummary = z
  .object({
    key: z.string(),
    name: z.string(),
    description: z.string(),
    prices: z.array(PlanPrice).describe("Display only: nothing is charged"),
    features: z.array(z.object({ key: z.string(), label: z.string(), included: z.boolean() })),
    limits: z.array(z.object({ key: z.string(), label: z.string(), value: z.int().nullable() })),
  })
  .openapi("PlanSummary");
export type PlanSummary = z.infer<typeof PlanSummary>;

export const PublicPlans = z
  .object({
    plans: z.array(PlanSummary),
    checkoutEnabled: z.boolean().describe("False until paid plans are approved and billing is on"),
    promotions: z.array(z.object({ id: z.string(), title: z.string(), body: z.string() })),
  })
  .openapi("PublicPlans");
export type PublicPlans = z.infer<typeof PublicPlans>;

export const MEMBERSHIP_SOURCES = ["free", "trial", "complimentary", "paid"] as const;

export const MembershipStatus = z
  .object({
    plan: PlanSummary,
    source: z.enum(MEMBERSHIP_SOURCES),
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable().describe("When a trial or complimentary membership ends"),
    usage: z.array(z.object({ key: z.string(), label: z.string(), used: z.int(), limit: z.int().nullable() })),
    checkoutEnabled: z.boolean(),
    billingHistory: z.array(z.object({ id: z.string(), date: z.iso.datetime(), description: z.string() })),
    announcement: z.string().nullable(),
  })
  .openapi("MembershipStatus");
export type MembershipStatus = z.infer<typeof MembershipStatus>;

export const ChoosePlanRequest = z.object({ plan: z.string().min(1).max(40) }).strict().openapi("ChoosePlanRequest");

// --- Admin -------------------------------------------------------------------------

export const AdminDashboard = z
  .object({
    accounts: z.int(),
    newLast30Days: z.int(),
    disabled: z.int(),
    admins: z.int(),
    byPlan: z.array(z.object({ plan: z.string(), source: z.string(), count: z.int() })),
  })
  .openapi("AdminDashboard");

export const AdminUser = z
  .object({
    id: z.string(),
    email: z.string(),
    createdAt: z.iso.datetime(),
    role: z.enum(["user", "admin"]),
    status: z.enum(["active", "disabled"]),
    twoFactor: z.boolean(),
    plan: z.string(),
    source: z.enum(MEMBERSHIP_SOURCES),
    endsAt: z.iso.datetime().nullable(),
  })
  .openapi("AdminUser");
export type AdminUser = z.infer<typeof AdminUser>;

export const AdminUserList = z.object({ users: z.array(AdminUser), nextCursor: z.string().nullable() }).openapi("AdminUserList");

export const GrantMembership = z
  .object({
    plan: z.string().min(1).max(40),
    source: z.enum(["trial", "complimentary"]),
    endsAt: z.iso.datetime().nullable().optional(),
    note: z.string().max(500).optional(),
  })
  .strict()
  .openapi("GrantMembership");

export const SetDisabled = z.object({ disabled: z.boolean() }).strict().openapi("SetDisabled");

export const AdminPlan = z
  .object({
    key: z.string(),
    name: z.string(),
    description: z.string(),
    public: z.boolean(),
    sortOrder: z.int(),
    prices: z.array(PlanPrice),
    entitlements: Entitlements,
  })
  .openapi("AdminPlan");
export type AdminPlan = z.infer<typeof AdminPlan>;

export const PlanInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    description: z.string().max(500),
    public: z.boolean(),
    sortOrder: z.int().min(0).max(1000),
    prices: z.array(PlanPrice).max(20),
    entitlements: Entitlements,
  })
  .partial()
  .strict()
  .openapi("PlanInput");

export const AppConfigSchema = z
  .object({
    registration: z.enum(["open", "invite", "closed"]).nullable().describe("null follows the server's REGISTRATION_MODE"),
    effectiveRegistration: z.enum(["open", "invite", "closed"]),
    checkoutEnabled: z.boolean(),
    billingAvailable: z.boolean().describe("BILLING_ENABLED=1 on the server; checkout can't be turned on without it"),
    announcement: z.string().nullable(),
  })
  .openapi("AppConfig");
export type AppConfigSchema = z.infer<typeof AppConfigSchema>;

export const AppConfigInput = z
  .object({
    registration: z.enum(["open", "invite", "closed"]).nullable(),
    checkoutEnabled: z.boolean(),
    announcement: z.string().trim().max(500).nullable(),
  })
  .partial()
  .strict()
  .openapi("AppConfigInput");

export const PromotionSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    body: z.string(),
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    active: z.boolean(),
  })
  .openapi("Promotion");

export const PromotionInput = z
  .object({
    title: z.string().trim().min(1).max(120),
    body: z.string().max(1000),
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    active: z.boolean(),
  })
  .partial()
  .strict()
  .openapi("PromotionInput");

export const AuditEntry = z
  .object({
    id: z.string(),
    adminEmail: z.string(),
    action: z.string(),
    targetUserId: z.string().nullable(),
    details: z.record(z.string(), z.unknown()),
    createdAt: z.iso.datetime(),
  })
  .openapi("AuditEntry");
