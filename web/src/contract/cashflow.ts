import { LocalDate } from "./common";
import { z } from "./zod";

/**
 * Cashflow (docs/adr/0020). Amounts travel as strings of integer minor units
 * ("123450" is ₹1,234.50) so they survive JSON as exact integers (ADR 0004).
 * Signed amounts are negative for money leaving an account.
 */

const Meta = {
  id: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};
export const Currency = z
  .string()
  .regex(/^[A-Z]{3}$/, "Use a three-letter currency code");
export const Minor = z
  .string()
  .regex(/^-?\d{1,18}$/, "Use whole minor units, e.g. 12345")
  .openapi({ example: "-123450" });
export const PosMinor = z
  .string()
  .regex(/^\d{1,18}$/, "Use whole minor units, e.g. 12345")
  .openapi({ example: "123450" });
export const Rate = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,12})?$/, "Use a decimal rate such as 83.25")
  .refine((r) => /[1-9]/.test(r), "Rate must be greater than zero")
  .openapi({ example: "83.2512" });
const Id = z.string().min(1).max(40);
const Text = (max: number) => z.string().trim().max(max);
const ClientId = z
  .string()
  .regex(/^c[a-z0-9]{20,31}$/)
  .optional();

// ---------------------------------------------------------------------------
// Profile and exchange rates
// ---------------------------------------------------------------------------

export const Favourite = z
  .object({
    id: Id,
    name: Text(60).min(1),
    amountMinor: PosMinor.nullish(),
    accountId: Id.nullish(),
    categoryId: Id.nullish(),
    payee: Text(120).nullish(),
  })
  .strict();
export const WatchItem = z
  .object({
    kind: z.enum(["category", "payee"]),
    key: Text(120).min(1),
    limitMinor: PosMinor,
  })
  .strict();

export const FinanceProfileInput = z
  .object({
    reportingCurrency: Currency,
    currencies: z.array(Currency).min(1).max(30),
    fyStartMonth: z.int().min(1).max(12),
    privacyMode: z.boolean(),
    taxTracking: z.boolean(),
    paymentMethods: z.array(Text(40).min(1)).max(30),
    favourites: z.array(Favourite).max(20),
    watchlist: z.array(WatchItem).max(30),
  })
  .partial()
  .strict()
  .openapi("FinanceProfileInput");
export const FinanceProfile = z
  .object({
    reportingCurrency: Currency,
    currencies: z.array(Currency),
    fyStartMonth: z.int(),
    privacyMode: z.boolean(),
    taxTracking: z.boolean(),
    paymentMethods: z.array(z.string()),
    favourites: z.array(Favourite),
    watchlist: z.array(WatchItem),
  })
  .openapi("FinanceProfile");
export type FinanceProfile = z.infer<typeof FinanceProfile>;

export const RATE_SOURCES = ["same", "manual", "ecb"] as const;
export const RateAnswer = z
  .object({
    from: Currency,
    to: Currency,
    date: LocalDate,
    rate: Rate.nullable(),
    source: z.enum(RATE_SOURCES).nullable(),
    rateDate: LocalDate.nullable(),
    fetchedAt: z.iso.datetime().nullable(),
  })
  .openapi("RateAnswer");
export type RateAnswer = z.infer<typeof RateAnswer>;
export const RateHistory = z
  .object({
    from: Currency,
    to: Currency,
    points: z.array(z.object({ date: LocalDate, rate: Rate })),
  })
  .openapi("RateHistory");
export const RateQuery = z.object({
  from: Currency,
  to: Currency,
  date: LocalDate.optional(),
});
export const RateHistoryQuery = z.object({
  from: Currency,
  to: Currency,
  start: LocalDate,
  end: LocalDate,
});
export const ManualRateInput = z
  .object({ from: Currency, to: Currency, rate: Rate, validFrom: LocalDate })
  .strict()
  .openapi("ManualRateInput");
export const ManualRate = ManualRateInput.extend(Meta).openapi("ManualRate");

// ---------------------------------------------------------------------------
// Accounts, categories, tags, recipients
// ---------------------------------------------------------------------------

export const ACCOUNT_TYPES = [
  "bank",
  "cash",
  "savings",
  "credit_card",
  "wallet",
  "other",
] as const;
export const ACCOUNT_TYPES_LABELS: Record<(typeof ACCOUNT_TYPES)[number], string> = {
  bank: "Bank accounts",
  cash: "Cash",
  savings: "Savings",
  credit_card: "Credit cards",
  wallet: "Wallets",
  other: "Other accounts",
};
export const AccountInput = z
  .object({
    id: ClientId,
    name: Text(80).min(1),
    type: z.enum(ACCOUNT_TYPES),
    currency: Currency,
    openingMinor: Minor.default("0"),
    creditLimitMinor: PosMinor.nullish(),
    statementDay: z.int().min(1).max(31).nullish(),
    dueDay: z.int().min(1).max(31).nullish(),
    institution: Text(80).nullish(),
    note: Text(1000).nullish(),
    sortOrder: z.int().min(0).max(10_000).default(0),
    archived: z.boolean().default(false),
  })
  .strict()
  .openapi("AccountInput");
export const Account = AccountInput.omit({ id: true })
  .extend(Meta)
  .extend({
    balanceMinor: Minor,
    pendingMinor: Minor,
    reportingBalanceMinor: Minor.nullable(),
    entries: z.int(),
  })
  .openapi("Account");
export type Account = z.infer<typeof Account>;
export const AccountList = z
  .object({ items: z.array(Account), currency: Currency })
  .openapi("AccountList");

export const CategoryInput = z
  .object({
    id: ClientId,
    name: Text(60).min(1),
    kind: z.enum(["expense", "income"]),
    parentId: Id.nullish(),
    nature: z.enum(["need", "want"]).nullish(),
    color: Text(20).nullish(),
    icon: Text(40).nullish(),
    sortOrder: z.int().min(0).max(10_000).default(0),
    archived: z.boolean().default(false),
  })
  .strict()
  .openapi("CategoryInput");
export const Category = CategoryInput.omit({ id: true })
  .extend(Meta)
  .extend({ system: z.string().nullable() })
  .openapi("Category");
export type Category = z.infer<typeof Category>;
export const CategoryList = z
  .object({ items: z.array(Category) })
  .openapi("CategoryList");

export const TagInput = z
  .object({ name: Text(40).min(1), color: Text(20).nullish() })
  .strict()
  .openapi("FinTagInput");
export const Tag = TagInput.extend({ id: z.string(), uses: z.int() }).openapi(
  "FinTag",
);
export const TagList = z.object({ items: z.array(Tag) }).openapi("FinTagList");

export const RECIPIENT_KINDS = [
  "own",
  "family",
  "friend",
  "other",
  "business",
] as const;
export const RecipientInput = z
  .object({
    id: ClientId,
    name: Text(120).min(1),
    kind: z.enum(RECIPIENT_KINDS),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullish(),
    currency: Currency.nullish(),
    note: Text(1000).nullish(),
    archived: z.boolean().default(false),
  })
  .strict()
  .openapi("RecipientInput");
export const Recipient = RecipientInput.omit({ id: true })
  .extend(Meta)
  .openapi("Recipient");
export const RecipientList = z
  .object({ items: z.array(Recipient) })
  .openapi("RecipientList");

// ---------------------------------------------------------------------------
// Transactions: one create request for all 12 types
// ---------------------------------------------------------------------------

/** The 12 transaction types of the Add Transaction form (CAPABILITIES lines 176-187). */
export const TXN_TYPES = [
  "expense", // Purchase / Expense
  "income", // Income
  "split", // Split / Group Expense
  "transfer", // Account Transfer
  "international", // International Transfer
  "recurring", // Recurring Expense
  "bill", // Bill Payment
  "subscription", // Subscription Payment
  "lent", // Money Lent
  "borrowed", // Money Borrowed
  "repayment", // Debt Repayment
  "refund", // Refund
] as const;
export type TxnType = (typeof TXN_TYPES)[number];
export const TXN_LABELS: Record<TxnType, string> = {
  expense: "Purchase / Expense",
  income: "Income",
  split: "Split / Group Expense",
  transfer: "Account Transfer",
  international: "International Transfer",
  recurring: "Recurring Expense",
  bill: "Bill Payment",
  subscription: "Subscription Payment",
  lent: "Money Lent",
  borrowed: "Money Borrowed",
  repayment: "Debt Repayment",
  refund: "Refund",
};

export const INTEREST_METHODS = [
  "none",
  "simple",
  "compound",
  "reducing",
  "fixed",
] as const;
export const DebtTermsInput = z
  .object({
    method: z.enum(INTEREST_METHODS).default("none"),
    ratePct: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,4})?$/, "Use a yearly percentage such as 10.5")
      .nullish(),
    compounding: z.enum(["monthly", "yearly"]).nullish(),
    fixedInterestMinor: PosMinor.nullish(),
    termMonths: z.int().min(1).max(600).nullish(),
    dueDate: LocalDate.nullish(),
  })
  .strict();

export const LINE_KINDS = ["split", "item", "tax", "shipping"] as const;
export const LineInput = z
  .object({
    kind: z.enum(LINE_KINDS),
    categoryId: Id.nullish(),
    label: Text(120).nullish(),
    amountMinor: PosMinor,
  })
  .strict();
export const RepeatInput = z
  .object({
    frequency: z.enum(["weekly", "monthly", "yearly"]),
    interval: z.int().min(1).max(12).default(1),
    until: LocalDate.nullish(),
  })
  .strict();

export const TxnCreate = z
  .object({
    id: ClientId,
    type: z.enum(TXN_TYPES),
    date: LocalDate,
    accountId: Id,
    amountMinor: PosMinor,
    categoryId: Id.nullish(),
    payee: Text(120).nullish(),
    note: Text(2000).nullish(),
    paymentMethod: Text(40).nullish(),
    taxMinor: PosMinor.nullish(),
    tags: z.array(Text(40).min(1)).max(20).default([]),
    lines: z.array(LineInput).max(50).default([]),
    rate: Rate.nullish(), // account currency -> reporting currency, overrides the looked-up rate
    tripId: Id.nullish(),
    // split
    participants: z
      .array(
        z.object({ name: Text(120).min(1), amountMinor: PosMinor }).strict(),
      )
      .max(30)
      .default([]),
    // transfer / international
    toAccountId: Id.nullish(),
    toAmountMinor: PosMinor.nullish(),
    transferRate: Rate.nullish(),
    feeMinor: PosMinor.nullish(),
    recipientId: Id.nullish(),
    purpose: Text(200).nullish(),
    received: z.boolean().default(false),
    // recurring
    repeat: RepeatInput.nullish(),
    // bill / subscription
    billOccurrenceId: Id.nullish(),
    // lent / borrowed / repayment
    counterparty: Text(120).nullish(),
    debt: DebtTermsInput.nullish(),
    debtId: Id.nullish(),
    // refund
    refundOfId: Id.nullish(),
  })
  .strict()
  .openapi("TxnCreate");
export type TxnCreate = z.infer<typeof TxnCreate>;

export const TxnLine = z.object({
  id: z.string(),
  kind: z.string(),
  categoryId: z.string().nullable(),
  label: z.string().nullable(),
  amountMinor: PosMinor,
});
export const Txn = z
  .object({
    ...Meta,
    type: z.enum(TXN_TYPES),
    role: z.enum(["main", "out", "in", "fee"]),
    groupId: z.string().nullable(),
    date: LocalDate,
    accountId: z.string(),
    amountMinor: Minor,
    currency: Currency,
    reportingCurrency: Currency,
    rate: Rate,
    reportingMinor: Minor,
    personalMinor: Minor.nullable(),
    categoryId: z.string().nullable(),
    payee: z.string().nullable(),
    note: z.string().nullable(),
    paymentMethod: z.string().nullable(),
    taxMinor: PosMinor.nullable(),
    status: z.enum(["cleared", "pending", "in_transit"]),
    settledAt: LocalDate.nullable(),
    reconciled: z.boolean(),
    refundOfId: z.string().nullable(),
    billOccurrenceId: z.string().nullable(),
    debtId: z.string().nullable(),
    tripId: z.string().nullable(),
    recipientId: z.string().nullable(),
    purpose: z.string().nullable(),
    repeat: RepeatInput.nullable(),
    tags: z.array(z.string()),
    lines: z.array(TxnLine),
    deletedAt: z.iso.datetime().nullable(),
  })
  .openapi("Txn");
export type Txn = z.infer<typeof Txn>;
export const TxnCreated = Txn.extend({ related: z.array(Txn) }).openapi(
  "TxnCreated",
);

export const TxnPatch = z
  .object({
    date: LocalDate,
    amountMinor: PosMinor,
    categoryId: Id.nullable(),
    payee: Text(120).nullable(),
    note: Text(2000).nullable(),
    paymentMethod: Text(40).nullable(),
    taxMinor: PosMinor.nullable(),
    tags: z.array(Text(40).min(1)).max(20),
    lines: z.array(LineInput).max(50),
    rate: Rate,
    reconciled: z.boolean(),
    tripId: Id.nullable(),
    status: z.enum(["cleared", "pending"]),
  })
  .partial()
  .strict()
  .openapi("TxnPatch");

export const TxnQuery = z.object({
  q: z.string().max(120).optional(),
  accountId: z.string().optional(),
  categoryId: z.string().optional(),
  tag: z.string().optional(),
  type: z.enum(TXN_TYPES).optional(),
  status: z.enum(["cleared", "pending", "in_transit"]).optional(),
  tripId: z.string().optional(),
  from: LocalDate.optional(),
  to: LocalDate.optional(),
  min: PosMinor.optional(),
  max: PosMinor.optional(),
  deleted: z.enum(["0", "1"]).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
export const TxnList = z
  .object({
    items: z.array(Txn),
    nextCursor: z.string().nullable(),
    currency: Currency,
    totals: z.object({ income: Minor, expense: Minor, net: Minor }),
  })
  .openapi("TxnList");

export const ReceiveRequest = z
  .object({ date: LocalDate, amountMinor: PosMinor.nullish() })
  .strict()
  .openapi("ReceiveRequest");
export const BULK_ACTIONS = [
  "categorise",
  "tag",
  "untag",
  "delete",
  "restore",
  "reconcile",
  "unreconcile",
] as const;
export const BulkTxnRequest = z
  .object({
    ids: z.array(Id).min(1).max(500),
    action: z.enum(BULK_ACTIONS),
    categoryId: Id.nullish(),
    tag: Text(40).nullish(),
  })
  .strict()
  .openapi("BulkTxnRequest");
export const BulkResult = z.object({ changed: z.int() }).openapi("BulkResult");

// ---------------------------------------------------------------------------
// Planning: budgets, funds, pay schedules
// ---------------------------------------------------------------------------

export const BudgetLineInput = z
  .object({
    id: Id.optional(),
    categoryId: Id.nullish(),
    amountMinor: PosMinor,
    rollover: z.boolean().default(false),
    optional: z.boolean().default(false),
  })
  .strict();
export const BudgetInput = z
  .object({
    id: ClientId,
    name: Text(80).min(1),
    kind: z.enum(["standard", "envelope"]).default("standard"),
    cycle: z.enum(["monthly", "weekly", "event"]).default("monthly"),
    startDay: z.int().min(0).max(28).default(1),
    currency: Currency,
    carryForward: z.boolean().default(false),
    startDate: LocalDate.nullish(),
    endDate: LocalDate.nullish(),
    tripId: Id.nullish(),
    lines: z.array(BudgetLineInput).max(100).default([]),
    archived: z.boolean().default(false),
  })
  .strict()
  .openapi("BudgetInput");
export const Budget = BudgetInput.omit({ id: true, lines: true })
  .extend(Meta)
  .extend({ lines: z.array(BudgetLineInput.extend({ id: z.string() })) })
  .openapi("Budget");
export const BudgetLineStatus = z.object({
  lineId: z.string(),
  categoryId: z.string().nullable(),
  optional: z.boolean(),
  planned: Minor,
  spent: Minor,
  remaining: Minor,
  pct: z.int(),
  carriedIn: Minor,
  movedIn: Minor,
  movedOut: Minor,
});
export const BudgetStatus = z
  .object({
    budget: Budget,
    period: z.object({ start: LocalDate, end: LocalDate }),
    lines: z.array(BudgetLineStatus),
    total: z.object({
      planned: Minor,
      spent: Minor,
      remaining: Minor,
      pct: z.int(),
    }),
    unbudgeted: Minor,
  })
  .openapi("BudgetStatus");
export const BudgetList = z
  .object({ items: z.array(BudgetStatus) })
  .openapi("BudgetList");
export const BudgetMoveInput = z
  .object({
    fromLineId: Id.nullish(),
    toLineId: Id.nullish(),
    amountMinor: PosMinor,
    period: LocalDate.nullish(),
  })
  .strict()
  .refine(
    (m) => m.fromLineId || m.toLineId,
    "Choose where the money moves from or to",
  )
  .openapi("BudgetMoveInput");

export const FundInput = z
  .object({
    id: ClientId,
    name: Text(80).min(1),
    kind: z.enum(["savings", "emergency", "sinking"]),
    currency: Currency,
    targetMinor: PosMinor,
    savedMinor: PosMinor.default("0"),
    targetDate: LocalDate.nullish(),
    monthlyMinor: PosMinor.nullish(),
    accountId: Id.nullish(),
    archived: z.boolean().default(false),
  })
  .strict()
  .openapi("FundInput");
export const Fund = FundInput.omit({ id: true })
  .extend(Meta)
  .extend({ balanceMinor: Minor, pct: z.int() })
  .openapi("Fund");
export const FundList = z.object({ items: z.array(Fund) }).openapi("FundList");

export const PayScheduleInput = z
  .object({
    id: ClientId,
    name: Text(80).min(1),
    currency: Currency,
    amountMinor: PosMinor,
    frequency: z.enum(["monthly", "biweekly", "weekly"]),
    nextDate: LocalDate,
    accountId: Id.nullish(),
    active: z.boolean().default(true),
  })
  .strict()
  .openapi("PayScheduleInput");
export const PaySchedule = PayScheduleInput.omit({ id: true })
  .extend(Meta)
  .openapi("PaySchedule");
export const PayScheduleList = z
  .object({ items: z.array(PaySchedule) })
  .openapi("PayScheduleList");

export const Forecast = z
  .object({
    currency: Currency,
    months: z.array(
      z.object({
        month: z.string(),
        income: Minor,
        bills: Minor,
        spending: Minor,
        net: Minor,
      }),
    ),
  })
  .openapi("Forecast");
export const AffordRequest = z
  .object({ amountMinor: PosMinor, date: LocalDate.optional() })
  .strict()
  .openapi("AffordRequest");
export const AffordAnswer = z
  .object({
    affordable: z.boolean(),
    safeMinor: Minor,
    afterMinor: Minor,
    reason: z.string(),
  })
  .openapi("AffordAnswer");

// ---------------------------------------------------------------------------
// Bills and subscriptions
// ---------------------------------------------------------------------------

export const BILL_KINDS = ["bill", "subscription", "recharge", "tax"] as const;
export const BillInput = z
  .object({
    id: ClientId,
    name: Text(80).min(1),
    kind: z.enum(BILL_KINDS),
    currency: Currency,
    amountMinor: PosMinor.nullish(),
    variable: z.boolean().default(false),
    frequency: z.enum(["weekly", "monthly", "quarterly", "yearly", "once"]),
    interval: z.int().min(1).max(12).default(1),
    nextDue: LocalDate,
    accountId: Id.nullish(),
    categoryId: Id.nullish(),
    payee: Text(120).nullish(),
    status: z.enum(["active", "paused", "cancelled"]).default("active"),
    trialEnds: LocalDate.nullish(),
    reminderDays: z.int().min(0).max(30).default(3),
    autoRecord: z.boolean().default(false),
    lastUsedAt: LocalDate.nullish(),
    note: Text(1000).nullish(),
    archived: z.boolean().default(false),
  })
  .strict()
  .openapi("BillInput");
export const BillOccurrence = z
  .object({
    id: z.string(),
    billId: z.string(),
    dueDate: LocalDate,
    originalDue: LocalDate.nullable(),
    expectedMinor: PosMinor.nullable(),
    paidMinor: PosMinor,
    status: z.enum(["unpaid", "partial", "paid", "skipped"]),
    overdue: z.boolean(),
    name: z.string(),
    kind: z.enum(BILL_KINDS),
    currency: Currency,
  })
  .openapi("BillOccurrence");
export const Bill = BillInput.omit({ id: true })
  .extend(Meta)
  .extend({
    prices: z.array(z.object({ amountMinor: PosMinor, from: LocalDate })),
    occurrences: z.array(BillOccurrence),
    averagePaidMinor: PosMinor.nullable(),
  })
  .openapi("Bill");
export const BillList = z
  .object({
    items: z.array(Bill),
    timeline: z.array(BillOccurrence),
    monthlyTotalMinor: Minor,
    currency: Currency,
  })
  .openapi("BillList");
export const PayOccurrence = z
  .object({
    id: ClientId,
    date: LocalDate,
    amountMinor: PosMinor.nullish(),
    accountId: Id.nullish(),
  })
  .strict()
  .openapi("PayOccurrence");
export const RescheduleOccurrence = z
  .object({ dueDate: LocalDate })
  .strict()
  .openapi("RescheduleOccurrence");

// ---------------------------------------------------------------------------
// Debts and shared money
// ---------------------------------------------------------------------------

export const DebtInput = z
  .object({
    id: ClientId,
    direction: z.enum(["lent", "borrowed"]),
    counterparty: Text(120).min(1),
    currency: Currency,
    principalMinor: PosMinor,
    startDate: LocalDate,
    accountId: Id.nullish(),
    status: z.enum(["open", "settled", "written_off"]).default("open"),
    note: Text(1000).nullish(),
  })
  .extend(DebtTermsInput.shape)
  .strict()
  .openapi("DebtInput");
export const DebtPayment = z.object({
  id: z.string(),
  txnId: z.string().nullable(),
  date: LocalDate,
  principalMinor: PosMinor,
  interestMinor: PosMinor,
  feeMinor: PosMinor,
});
export const Debt = DebtInput.omit({ id: true })
  .extend(Meta)
  .extend({
    principalLeftMinor: PosMinor,
    interestDueMinor: PosMinor,
    totalDueMinor: PosMinor,
    interestPaidMinor: PosMinor,
    paidMinor: PosMinor,
    sourceTxnId: z.string().nullable(),
    payments: z.array(DebtPayment),
    emiMinor: PosMinor.nullable(),
  })
  .openapi("Debt");
export const DebtList = z
  .object({
    items: z.array(Debt),
    currency: Currency,
    owedToYouMinor: Minor,
    youOweMinor: Minor,
  })
  .openapi("DebtList");
export const ScheduleRow = z.object({
  n: z.int(),
  date: LocalDate,
  paymentMinor: PosMinor,
  interestMinor: PosMinor,
  principalMinor: PosMinor,
  balanceMinor: PosMinor,
});
export const DebtSchedule = z
  .object({
    rows: z.array(ScheduleRow),
    totalInterestMinor: PosMinor,
    payoffDate: LocalDate.nullable(),
    paymentMinor: PosMinor.nullable(),
  })
  .openapi("DebtSchedule");
export const PayoffRequest = z
  .object({
    budgetMinor: PosMinor,
    strategy: z.enum(["snowball", "avalanche"]),
    debtIds: z.array(Id).max(50).optional(),
  })
  .strict()
  .openapi("PayoffRequest");
export const PayoffPlan = z
  .object({
    strategy: z.enum(["snowball", "avalanche"]),
    order: z.array(
      z.object({
        id: z.string(),
        counterparty: z.string(),
        paidOffMonth: z.int().nullable(),
      }),
    ),
    months: z.int().nullable(),
    debtFreeDate: LocalDate.nullable(),
    totalInterestMinor: PosMinor.nullable(),
    currency: Currency,
  })
  .openapi("PayoffPlan");
export const ReminderDraft = z
  .object({ text: z.string() })
  .openapi("ReminderDraft");

// ---------------------------------------------------------------------------
// Overview, insights, reports
// ---------------------------------------------------------------------------

const Amount = z.object({
  key: z.string(),
  label: z.string(),
  amountMinor: Minor,
  count: z.int(),
});
export const Insights = z
  .object({
    currency: Currency,
    from: LocalDate,
    to: LocalDate,
    totals: z.object({ income: Minor, expense: Minor, net: Minor }),
    byCategory: z.array(Amount),
    byTag: z.array(Amount),
    byPayee: z.array(Amount),
    byMonth: z.array(
      z.object({ month: z.string(), income: Minor, expense: Minor }),
    ),
    byDay: z.array(z.object({ date: LocalDate, expense: Minor })),
    needsWants: z.object({ need: Minor, want: Minor, unset: Minor }),
    transfers: z.object({
      moved: Minor,
      inTransit: Minor,
      fees: Minor,
      sentAbroad: Minor,
    }),
    sentHome: z.array(
      z.object({
        recipientId: z.string(),
        name: z.string(),
        amountMinor: Minor,
        count: z.int(),
      }),
    ),
    tax: z.object({ paid: Minor, withheld: Minor }),
    interest: z.object({ paid: Minor, earned: Minor }),
    watchlist: z.array(
      z.object({
        kind: z.string(),
        key: z.string(),
        limitMinor: Minor,
        spentMinor: Minor,
      }),
    ),
    byCurrency: z.array(
      z.object({ currency: Currency, income: Minor, expense: Minor }),
    ),
  })
  .openapi("Insights");
export type Insights = z.infer<typeof Insights>;

export const Overview = z
  .object({
    currency: Currency,
    month: z.object({
      start: LocalDate,
      income: Minor,
      expense: Minor,
      net: Minor,
    }),
    cashMinor: Minor,
    inTransitMinor: Minor,
    cardsMinor: Minor,
    safeToSpend: z.object({
      safeMinor: Minor,
      dailyMinor: Minor,
      until: LocalDate,
    }),
    billsDue: z.array(BillOccurrence),
    budgets: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        pct: z.int(),
        remainingMinor: Minor,
        currency: Currency,
      }),
    ),
    recent: z.array(Txn),
    accounts: z.int(),
    privacyMode: z.boolean(),
    missingRates: z.array(Currency),
  })
  .openapi("CashflowOverview");

export const ReportDefinition = z
  .object({
    from: LocalDate.nullish(),
    to: LocalDate.nullish(),
    groupBy: z.enum(["category", "tag", "payee", "month", "account", "type"]),
    types: z.array(z.enum(TXN_TYPES)).max(12).nullish(),
    accountIds: z.array(Id).max(50).nullish(),
    categoryIds: z.array(Id).max(200).nullish(),
    tags: z.array(Text(40)).max(20).nullish(),
  })
  .strict();
export const SavedReportInput = z
  .object({ id: ClientId, name: Text(80).min(1), definition: ReportDefinition })
  .strict()
  .openapi("SavedReportInput");
export const SavedReport = SavedReportInput.omit({ id: true })
  .extend(Meta)
  .openapi("SavedReport");
export const SavedReportList = z
  .object({ items: z.array(SavedReport) })
  .openapi("SavedReportList");
export const ReportResult = z
  .object({
    currency: Currency,
    rows: z.array(
      z.object({
        key: z.string(),
        label: z.string(),
        income: Minor,
        expense: Minor,
        count: z.int(),
      }),
    ),
    totals: z.object({ income: Minor, expense: Minor }),
  })
  .openapi("ReportResult");

// ---------------------------------------------------------------------------
// CSV import and reconciliation
// ---------------------------------------------------------------------------

export const DATE_FORMATS = [
  "YYYY-MM-DD",
  "DD/MM/YYYY",
  "MM/DD/YYYY",
  "DD-MM-YYYY",
  "DD.MM.YYYY",
] as const;
export const ImportMapping = z
  .object({
    hasHeader: z.boolean().default(true),
    delimiter: z.enum([",", ";", "\t", "|"]).default(","),
    dateColumn: z.int().min(0).max(100),
    dateFormat: z.enum(DATE_FORMATS),
    descriptionColumn: z.int().min(0).max(100),
    amountColumn: z.int().min(0).max(100).nullish(),
    debitColumn: z.int().min(0).max(100).nullish(),
    creditColumn: z.int().min(0).max(100).nullish(),
    decimal: z.enum([".", ","]).default("."),
    negateAmounts: z.boolean().default(false),
  })
  .strict()
  .refine(
    (m) =>
      m.amountColumn != null ||
      (m.debitColumn != null && m.creditColumn != null),
    "Choose an amount column, or debit and credit columns",
  );
export const ImportPreviewRequest = z
  .object({
    csv: z.string().min(1).max(2_000_000),
    delimiter: z.enum([",", ";", "\t", "|"]).nullish(),
  })
  .strict()
  .openapi("ImportPreviewRequest");
export const ImportPreview = z
  .object({
    delimiter: z.string(),
    headers: z.array(z.string()),
    sample: z.array(z.array(z.string())),
    guess: ImportMapping.nullable(),
    rows: z.int(),
  })
  .openapi("ImportPreview");
export const ImportCreate = z
  .object({
    accountId: Id,
    fileName: Text(200).min(1),
    csv: z.string().min(1).max(2_000_000),
    mapping: ImportMapping,
    statementBalanceMinor: Minor.nullish(),
    statementDate: LocalDate.nullish(),
  })
  .strict()
  .openapi("ImportCreate");
export const ImportRow = z.object({
  id: z.string(),
  rowNo: z.int(),
  date: LocalDate,
  amountMinor: Minor,
  description: z.string(),
  status: z.enum(["new", "duplicate", "matched", "skipped", "imported"]),
  matchTxnId: z.string().nullable(),
  categoryId: z.string().nullable(),
});
export const ImportBatch = z
  .object({
    id: z.string(),
    accountId: z.string(),
    fileName: z.string(),
    status: z.enum(["review", "committed", "discarded"]),
    statementBalanceMinor: Minor.nullable(),
    statementDate: LocalDate.nullable(),
    rows: z.array(ImportRow),
    errors: z.array(z.object({ rowNo: z.int(), message: z.string() })),
    createdAt: z.iso.datetime(),
  })
  .openapi("ImportBatch");
export const ImportRowsPatch = z
  .object({
    rowIds: z.array(Id).min(1).max(5000),
    status: z.enum(["new", "skipped"]).nullish(),
    categoryId: Id.nullish(),
  })
  .strict()
  .openapi("ImportRowsPatch");
export const ImportCommitted = z
  .object({
    imported: z.int(),
    skipped: z.int(),
    reconciliation: z.lazy(() => Reconciliation).nullable(),
  })
  .openapi("ImportCommitted");
export const ReconcileRequest = z
  .object({ date: LocalDate, statementMinor: Minor })
  .strict()
  .openapi("ReconcileRequest");
export const EXPORT_KINDS = ["transactions", "budgets", "debts"] as const;
export const ExportQuery = z
  .object({
    kind: z.enum(EXPORT_KINDS).default("transactions"),
    format: z.enum(["csv", "xlsx"]).default("csv"),
    from: LocalDate.optional(),
    to: LocalDate.optional(),
  })
  .strict();
export const Reconciliation = z
  .object({
    accountId: z.string(),
    date: LocalDate,
    computedMinor: Minor,
    statementMinor: Minor,
    differenceMinor: Minor,
    unreconciled: z.array(Txn),
  })
  .openapi("Reconciliation");

export const SafeToSpend = z
  .object({
    currency: Currency,
    availableMinor: Minor,
    billsDueMinor: Minor,
    fundsDueMinor: Minor,
    until: LocalDate,
    safeMinor: Minor,
    dailyMinor: Minor,
  })
  .openapi("SafeToSpend");
export const ManualRateList = z
  .object({ items: z.array(ManualRate) })
  .openapi("ManualRateList");
export const ImportList = z
  .object({ items: z.array(ImportBatch) })
  .openapi("ImportList");

export type AccountList = z.infer<typeof AccountList>;
export type Tag = z.infer<typeof Tag>;
export type Recipient = z.infer<typeof Recipient>;
export type ManualRate = z.infer<typeof ManualRate>;
export type TxnCreated = z.infer<typeof TxnCreated>;
export type TxnList = z.infer<typeof TxnList>;
export type Budget = z.infer<typeof Budget>;
export type BudgetStatus = z.infer<typeof BudgetStatus>;
export type Fund = z.infer<typeof Fund>;
export type PaySchedule = z.infer<typeof PaySchedule>;
export type Forecast = z.infer<typeof Forecast>;
export type AffordAnswer = z.infer<typeof AffordAnswer>;
export type SafeToSpend = z.infer<typeof SafeToSpend>;
export type Bill = z.infer<typeof Bill>;
export type BillList = z.infer<typeof BillList>;
export type BillOccurrence = z.infer<typeof BillOccurrence>;
export type Debt = z.infer<typeof Debt>;
export type DebtList = z.infer<typeof DebtList>;
export type DebtSchedule = z.infer<typeof DebtSchedule>;
export type PayoffPlan = z.infer<typeof PayoffPlan>;
export type Overview = z.infer<typeof Overview>;
export type SavedReport = z.infer<typeof SavedReport>;
export type ReportResult = z.infer<typeof ReportResult>;
export type ImportPreview = z.infer<typeof ImportPreview>;
export type ImportBatch = z.infer<typeof ImportBatch>;
export type ImportCommitted = z.infer<typeof ImportCommitted>;
export type ImportMapping = z.infer<typeof ImportMapping>;
export type Reconciliation = z.infer<typeof Reconciliation>;
