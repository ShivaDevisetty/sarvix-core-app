"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import type { Account, Category, FinanceProfile } from "@/contract/cashflow";
import { fromMinor, toMinor } from "@/lib/money";
import { cx, SubNav, useLoad } from "@/modules/life/ui/kit";

/** Shared pieces for the Cashflow and Wealth screens. Amounts are minor units as strings. */

export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SAR", "QAR", "KWD", "OMR", "BHD", "SGD", "AUD", "CAD", "NZD", "JPY", "CNY", "HKD", "CHF", "SEK", "NOK", "DKK", "THB", "MYR", "IDR", "PHP", "VND", "ZAR", "BRL", "MXN", "KRW"];

const locale = () => (typeof navigator === "undefined" ? "en-IN" : navigator.language || "en-IN");

/** Formats minor units exactly (no floating point) in the person's locale. */
export function money(minor: string | bigint | null | undefined, currency: string, opts: { sign?: boolean } = {}) {
  if (minor == null || minor === "") return "—";
  try {
    const v = typeof minor === "bigint" ? minor : BigInt(minor);
    const text = new Intl.NumberFormat(locale(), { style: "currency", currency, signDisplay: opts.sign ? "exceptZero" : "auto" }).format(fromMinor(v, currency) as unknown as number);
    return text;
  } catch {
    return `${minor} ${currency}`;
  }
}

/** Typed amount ("1,234.50") to minor units as a string; null when blank or not a positive amount. */
export function parseMoney(text: string, currency: string): string | null {
  const clean = text.replace(/[\s,]/g, "");
  if (!clean) return null;
  try {
    const v = toMinor(clean, currency);
    return v > 0n ? v.toString() : null;
  } catch {
    return null;
  }
}

/** Minor units back to a typed amount for editing ("123450" → "1234.50"). */
export const typed = (minor: string | null | undefined, currency: string) => (minor ? fromMinor(BigInt(minor), currency) : "");

/** Major units as a number for charts only; exact values are shown as text. */
export const chartValue = (minor: string | bigint, currency: string) => Number(fromMinor(typeof minor === "bigint" ? minor : BigInt(minor), currency));

const Privacy = createContext<{ hidden: boolean; toggle: () => void }>({ hidden: false, toggle: () => {} });

export function PrivacyProvider({ on, children }: { on: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const toggle = () => setShown((s) => !s);
  return (
    <Privacy.Provider value={{ hidden: on && !shown, toggle }}>
      {on && (
        <div className="-mb-3 flex justify-end">
          <button type="button" onClick={toggle} aria-pressed={shown} className="rounded-full px-3 py-1 text-sm underline">
            {shown ? "Hide amounts" : "Show amounts"}
          </button>
        </div>
      )}
      {children}
    </Privacy.Provider>
  );
}
export const usePrivacy = () => useContext(Privacy);

/**
 * An amount that privacy mode hides until "Show amounts" is pressed. It is
 * plain text, so it can sit inside a row button or a link.
 */
export function Amount({ minor, currency, sign, className, tone }: { minor: string | bigint | null | undefined; currency: string; sign?: boolean; className?: string; tone?: boolean }) {
  const { hidden } = usePrivacy();
  const negative = minor != null && minor !== "" && BigInt(minor) < 0n;
  if (hidden) {
    return (
      <span className={cx("tabular-nums text-muted", className)} aria-label="Hidden amount">
        •••••
      </span>
    );
  }
  return <span className={cx("tabular-nums", tone && negative && "text-danger", className)}>{money(minor, currency, { sign })}</span>;
}

export const CASHFLOW_NAV = [
  { href: "", label: "Overview" },
  { href: "/transactions", label: "Transactions" },
  { href: "/accounts", label: "Accounts" },
  { href: "/budgets", label: "Budgets" },
  { href: "/bills", label: "Bills" },
  { href: "/debts", label: "Debts" },
  { href: "/insights", label: "Insights" },
  { href: "/import", label: "Import" },
  { href: "/settings", label: "Settings" },
];
export const CashflowNav = () => <div className="print:hidden"><SubNav base="/cashflow" items={CASHFLOW_NAV} /></div>;

/** Accounts, categories and the profile, which most screens need. */
export function useLookups() {
  const profile = useLoad<FinanceProfile>("/api/v1/cashflow/profile");
  const accounts = useLoad<{ items: Account[]; currency: string }>("/api/v1/cashflow/accounts");
  const categories = useLoad<{ items: Category[] }>("/api/v1/cashflow/categories");
  const reload = () => Promise.all([profile.reload(), accounts.reload(), categories.reload()]);
  return {
    profile: profile.data,
    accounts: accounts.data?.items ?? [],
    categories: categories.data?.items ?? [],
    ready: !!profile.data && !!accounts.data && !!categories.data,
    error: profile.error ?? accounts.error ?? categories.error,
    reload,
  };
}

export const catName = (cats: Category[], id: string | null | undefined) => (id ? (cats.find((c) => c.id === id)?.name ?? "—") : "Uncategorised");
export const accName = (accs: Account[], id: string | null | undefined) => (id ? (accs.find((a) => a.id === id)?.name ?? "—") : "—");

/** Category options with subcategories indented under their parent. */
export function CategoryOptions({ categories, kind }: { categories: Category[]; kind?: "expense" | "income" }) {
  const live = categories.filter((c) => !c.archived && (!kind || c.kind === kind));
  const parents = live.filter((c) => !c.parentId);
  return (
    <>
      {parents.map((p) => [
        <option key={p.id} value={p.id}>{p.name}</option>,
        ...live.filter((c) => c.parentId === p.id).map((c) => <option key={c.id} value={c.id}>{`  ${c.name}`}</option>),
      ])}
    </>
  );
}

export const ACCOUNT_LABEL: Record<string, string> = { bank: "Bank", cash: "Cash", savings: "Savings", credit_card: "Credit card", wallet: "Wallet", other: "Other" };
export const METHOD_LABEL: Record<string, string> = { none: "No interest", simple: "Simple interest", compound: "Compound interest", reducing: "Reducing balance (EMI)", fixed: "Fixed interest" };
