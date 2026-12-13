import { Currency, Minor, PosMinor } from "./cashflow";
import { LocalDate } from "./common";
import { z } from "./zod";

/**
 * Wealth (docs/adr/0021). Net worth is computed from Cashflow accounts and
 * debts plus the assets and liabilities kept here; nothing is copied. Amounts
 * are minor units as strings, like Cashflow.
 */

const Meta = {
  id: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};
const Text = (max: number) => z.string().trim().max(max);
const ClientId = z
  .string()
  .regex(/^c[a-z0-9]{20,31}$/)
  .optional();

export const ASSET_TYPES = [
  "fixed_deposit",
  "retirement",
  "real_estate",
  "gold",
  "silver",
  "vehicle",
  "investment",
  "cash",
  "other",
] as const;
export const ASSET_LABELS: Record<(typeof ASSET_TYPES)[number], string> = {
  fixed_deposit: "Fixed deposit",
  retirement: "Retirement (EPF, PPF, 401(k)…)",
  real_estate: "Property",
  gold: "Gold",
  silver: "Silver",
  vehicle: "Vehicle",
  investment: "Investments",
  cash: "Cash",
  other: "Other",
};

export const AssetInput = z
  .object({
    id: ClientId,
    name: Text(120).min(1),
    type: z.enum(ASSET_TYPES),
    currency: Currency,
    liquid: z.boolean().default(false).describe("Can become cash within days"),
    accountId: z
      .string()
      .nullish()
      .describe(
        "A Cashflow account this asset is; then it is counted once, from the account",
      ),
    note: Text(2000).nullish(),
    archived: z.boolean().default(false),
    valueMinor: PosMinor.nullish().describe(
      "Adds a valuation for valueDate (or today) when given",
    ),
    valueDate: LocalDate.nullish(),
  })
  .strict()
  .openapi("AssetInput");

export const Valuation = z.object({
  id: z.string(),
  date: LocalDate,
  valueMinor: PosMinor,
});
export const Asset = z
  .object({
    ...Meta,
    name: z.string(),
    type: z.enum(ASSET_TYPES),
    currency: Currency,
    liquid: z.boolean(),
    accountId: z.string().nullable(),
    note: z.string().nullable(),
    archived: z.boolean(),
    valueMinor: Minor.nullable().describe(
      "Latest valuation, or the linked account's balance",
    ),
    valueDate: LocalDate.nullable(),
    valuations: z.array(Valuation),
  })
  .openapi("Asset");
export const AssetList = z
  .object({ items: z.array(Asset) })
  .openapi("AssetList");
export const ValuationInput = z
  .object({ date: LocalDate, valueMinor: PosMinor })
  .strict()
  .openapi("ValuationInput");

export const LIABILITY_TYPES = [
  "tax",
  "accrued_interest",
  "mortgage",
  "other",
] as const;
export const LiabilityInput = z
  .object({
    id: ClientId,
    name: Text(120).min(1),
    type: z.enum(LIABILITY_TYPES),
    currency: Currency,
    balanceMinor: PosMinor,
    asOf: LocalDate,
    note: Text(2000).nullish(),
    archived: z.boolean().default(false),
  })
  .strict()
  .openapi("LiabilityInput");
export const Liability = LiabilityInput.omit({ id: true })
  .extend(Meta)
  .openapi("Liability");
export const LiabilityList = z
  .object({ items: z.array(Liability) })
  .openapi("LiabilityList");

export const GOAL_KINDS = ["net_worth", "liquid"] as const;
export const GoalInput = z
  .object({
    id: ClientId,
    name: Text(120).min(1),
    kind: z.enum(GOAL_KINDS),
    currency: Currency,
    targetMinor: PosMinor,
    targetDate: LocalDate.nullish(),
  })
  .strict()
  .openapi("WealthGoalInput");
export const Goal = GoalInput.omit({ id: true })
  .extend({
    ...Meta,
    currentMinor: Minor.nullable(),
    pct: z.int(),
    achievedAt: z.iso.datetime().nullable(),
    milestoneId: z.string().nullable(),
  })
  .openapi("WealthGoal");
export const GoalList = z
  .object({ items: z.array(Goal) })
  .openapi("WealthGoalList");

const Share = z.object({
  key: z.string(),
  label: z.string(),
  amountMinor: Minor,
});
export const Snapshot = z
  .object({
    month: LocalDate,
    currency: Currency,
    totalMinor: Minor,
    liquidMinor: Minor,
    assetsMinor: Minor,
    liabilitiesMinor: Minor,
  })
  .openapi("NetWorthSnapshot");
export const WealthOverview = z
  .object({
    currency: Currency,
    date: LocalDate,
    totalMinor: Minor,
    liquidMinor: Minor,
    assetsMinor: Minor,
    liabilitiesMinor: Minor,
    byType: z.array(Share).describe("What you own, by kind"),
    byCurrency: z.array(Share).describe("What you own, by currency"),
    owed: z.array(Share).describe("What you owe, by kind"),
    history: z.array(Snapshot),
    goals: z.array(Goal),
    missingRates: z.array(Currency),
    privacyMode: z.boolean(),
  })
  .openapi("WealthOverview");

export type Asset = z.infer<typeof Asset>;
export type Liability = z.infer<typeof Liability>;
export type Goal = z.infer<typeof Goal>;
export type WealthOverview = z.infer<typeof WealthOverview>;
