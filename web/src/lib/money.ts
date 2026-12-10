/**
 * Money helpers shared by every financial feature (docs/adr/0004).
 *
 * Amounts are integer minor units held in `bigint` (paise, cents, fils...).
 * Decimal strings are parsed digit by digit, never through floating point.
 */

/** ISO 4217 minor-unit exponents that differ from the default of 2. */
const EXPONENT_OVERRIDES: Record<string, number> = {
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0,
  PYG: 0, RWF: 0, UGX: 0, UYI: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
};

const CURRENCY_CODE = /^[A-Z]{3}$/;

export function assertCurrency(code: string): void {
  if (!CURRENCY_CODE.test(code)) {
    throw new RangeError(`Invalid ISO 4217 currency code: ${code}`);
  }
}

/** Number of decimal places the currency uses (2 for INR/USD, 0 for VND, 3 for KWD). */
export function currencyExponent(code: string): number {
  assertCurrency(code);
  return EXPONENT_OVERRIDES[code] ?? 2;
}

/**
 * Parses a decimal string such as "1234.5" or "-0.07" into minor units.
 * Rejects more decimal places than the currency allows instead of rounding.
 */
export function toMinor(amount: string, currency: string): bigint {
  const exp = currencyExponent(currency);
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!match) throw new RangeError(`Invalid amount: ${amount}`);
  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > exp) {
    throw new RangeError(`${currency} allows at most ${exp} decimal places: ${amount}`);
  }
  const minor = BigInt(whole + fraction.padEnd(exp, "0"));
  return sign ? -minor : minor;
}

/** Formats minor units back into a plain decimal string ("1234.50"). */
export function fromMinor(minor: bigint, currency: string): string {
  const exp = currencyExponent(currency);
  const negative = minor < 0n;
  const digits = (negative ? -minor : minor).toString().padStart(exp + 1, "0");
  const whole = digits.slice(0, digits.length - exp);
  const fraction = digits.slice(digits.length - exp);
  return `${negative ? "-" : ""}${whole}${exp > 0 ? `.${fraction}` : ""}`;
}

/**
 * Splits an amount by integer weights so the parts always add up to the
 * original (largest-remainder method). Used for split expenses and
 * category splits, where losing or inventing a paisa is not acceptable.
 */
export function allocate(total: bigint, weights: readonly number[]): bigint[] {
  if (weights.length === 0) throw new RangeError("At least one weight is required");
  if (weights.some((w) => !Number.isInteger(w) || w < 0)) {
    throw new RangeError("Weights must be non-negative integers");
  }
  const sum = BigInt(weights.reduce((a, b) => a + b, 0));
  if (sum === 0n) throw new RangeError("Weights must not all be zero");

  const negative = total < 0n;
  const abs = negative ? -total : total;
  const parts = weights.map((w) => (abs * BigInt(w)) / sum);
  const remainders = weights.map((w, i) => ({ i, r: (abs * BigInt(w)) % sum }));
  let left = abs - parts.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
  for (const { i } of remainders) {
    if (left === 0n) break;
    parts[i] += 1n;
    left -= 1n;
  }
  return negative ? parts.map((p) => -p) : parts;
}

/** Divides with round-half-to-even (banker's rounding); den must be positive. */
function divHalfEven(num: bigint, den: bigint): bigint {
  const negative = num < 0n;
  const abs = negative ? -num : num;
  let q = abs / den;
  const r2 = (abs % den) * 2n;
  if (r2 > den || (r2 === den && q % 2n === 1n)) q += 1n;
  return negative ? -q : q;
}

const RATE = /^(\d+)(?:\.(\d+))?$/;

/** Parses a positive exchange rate such as "83.2512" into an exact fraction. */
export function parseRate(rate: string): { num: bigint; den: bigint } {
  const match = RATE.exec(rate.trim());
  if (!match) throw new RangeError(`Invalid rate: ${rate}`);
  const [, whole, fraction = ""] = match;
  if (fraction.length > 18) throw new RangeError(`Rate has too many decimals: ${rate}`);
  const num = BigInt(whole + fraction);
  if (num === 0n) throw new RangeError("Rate must be greater than zero");
  return { num, den: 10n ** BigInt(fraction.length) };
}

/**
 * Converts minor units of `from` into minor units of `to`, where one unit of
 * `from` is worth `rate` units of `to`. Rounds once, half to even
 * (docs/adr/0004).
 */
export function convert(minor: bigint, from: string, to: string, rate: string): bigint {
  const { num, den } = parseRate(rate);
  const expFrom = currencyExponent(from);
  const expTo = currencyExponent(to);
  return divHalfEven(minor * num * 10n ** BigInt(expTo), den * 10n ** BigInt(expFrom));
}

/**
 * The rate from A to B given both rates from a common base (ECB publishes
 * EUR -> X), as a decimal string with `digits` significant digits, rounded
 * half to even. Conversions always use the stored string, so a saved record
 * can be recomputed exactly.
 */
export function crossRate(baseToFrom: string, baseToTo: string, digits = 10): string {
  const a = parseRate(baseToFrom);
  const b = parseRate(baseToTo);
  const num = b.num * a.den;
  const den = b.den * a.num;
  const floor = 10n ** BigInt(digits - 1);
  let scale = 0;
  while ((num * 10n ** BigInt(scale)) / den < floor) scale += 1;
  const scaled = divHalfEven(num * 10n ** BigInt(scale), den);
  if (scale === 0) return scaled.toString();
  const text = scaled.toString().padStart(scale + 1, "0");
  const whole = text.slice(0, text.length - scale);
  const fraction = text.slice(text.length - scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

/**
 * Locale-aware display, e.g. ₹1,23,456.00 for en-IN or $123,456.00 for en-US.
 * Display only: never parse the result back.
 */
export function formatMoney(minor: bigint, currency: string, locale = "en-IN"): string {
  const exp = currencyExponent(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(fromMinor(minor, currency) as unknown as number);
}
