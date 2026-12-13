import { describe, expect, it } from "vitest";
import { allocate, currencyExponent, formatMoney, fromMinor, toMinor, convert, crossRate, parseRate } from "./money";

describe("currencyExponent", () => {
  it("knows the precision of target currencies", () => {
    expect(currencyExponent("INR")).toBe(2);
    expect(currencyExponent("USD")).toBe(2);
    expect(currencyExponent("VND")).toBe(0);
    expect(currencyExponent("KWD")).toBe(3);
  });
  it("rejects malformed codes", () => {
    expect(() => currencyExponent("inr")).toThrow(RangeError);
  });
});

describe("toMinor / fromMinor", () => {
  it("round-trips without floating point error", () => {
    expect(toMinor("0.1", "USD") + toMinor("0.2", "USD")).toBe(30n);
    expect(fromMinor(toMinor("1234.5", "INR"), "INR")).toBe("1234.50");
    expect(fromMinor(toMinor("-0.07", "USD"), "USD")).toBe("-0.07");
    expect(fromMinor(toMinor("25000", "VND"), "VND")).toBe("25000");
    expect(fromMinor(toMinor("1.234", "KWD"), "KWD")).toBe("1.234");
  });
  it("handles amounts beyond Number.MAX_SAFE_INTEGER", () => {
    expect(fromMinor(toMinor("123456789012345678.99", "INR"), "INR")).toBe(
      "123456789012345678.99",
    );
  });
  it("refuses extra precision instead of rounding", () => {
    expect(() => toMinor("1.005", "USD")).toThrow(RangeError);
    expect(() => toMinor("1.5", "VND")).toThrow(RangeError);
    expect(() => toMinor("1e3", "USD")).toThrow(RangeError);
  });
});

describe("allocate", () => {
  it("never loses or invents a minor unit", () => {
    const parts = allocate(100n, [1, 1, 1]);
    expect(parts).toEqual([34n, 33n, 33n]);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(100n);
  });
  it("respects weights and negative totals", () => {
    expect(allocate(1000n, [3, 1])).toEqual([750n, 250n]);
    expect(allocate(-100n, [1, 1, 1])).toEqual([-34n, -33n, -33n]);
  });
  it("rejects invalid weights", () => {
    expect(() => allocate(100n, [])).toThrow(RangeError);
    expect(() => allocate(100n, [0, 0])).toThrow(RangeError);
    expect(() => allocate(100n, [1.5])).toThrow(RangeError);
  });
});

describe("formatMoney", () => {
  it("uses lakh grouping for India", () => {
    expect(formatMoney(12345600n, "INR", "en-IN")).toBe("₹1,23,456.00");
  });
  it("uses the currency's own precision", () => {
    expect(formatMoney(25000n, "VND", "en-US")).toContain("25,000");
    expect(formatMoney(12345600n, "USD", "en-US")).toBe("$123,456.00");
  });
});

// Shared vectors: the Flutter suite runs the same file (mobile/test/money_test.dart).
import vectors from "../../../contract/test-vectors/money.json";

describe("shared money vectors", () => {
  it.each(vectors.exponent)("exponent of $currency", ({ currency, exponent }) => {
    expect(currencyExponent(currency)).toBe(exponent);
  });
  it.each(vectors.roundTrip)("round-trips $input $currency", ({ input, currency, minor, output }) => {
    expect(toMinor(input, currency)).toBe(BigInt(minor));
    expect(fromMinor(BigInt(minor), currency)).toBe(output);
  });
  it.each(vectors.rejected)("rejects $input $currency", ({ input, currency }) => {
    expect(() => toMinor(input, currency)).toThrow(RangeError);
  });
  it.each(vectors.allocate)("allocates $total by $weights", ({ total, weights, parts }) => {
    expect(allocate(BigInt(total), weights)).toEqual(parts.map(BigInt));
  });
  it.each(vectors.convert)("converts $minor $from to $to at $rate", ({ minor, from, to, rate, result }) => {
    expect(convert(BigInt(minor), from, to, rate)).toBe(BigInt(result));
  });
  it.each(vectors.crossRate)("cross rate $baseToFrom / $baseToTo", ({ baseToFrom, baseToTo, rate }) => {
    expect(crossRate(baseToFrom, baseToTo)).toBe(rate);
  });
  it.each(vectors.rejectedRates)("rejects rate %j", (rate) => {
    expect(() => parseRate(rate)).toThrow(RangeError);
  });
});
