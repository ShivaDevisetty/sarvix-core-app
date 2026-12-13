import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkDigit, parseMrz } from "./mrz";
import { findDates, findNumbers } from "./ocr";
import { countryFromMrz, numberLooksValid, templateFor } from "./templates";
import { daysBetween, expiryState, lastFour } from "./types";

const vectors = JSON.parse(readFileSync(resolve(__dirname, "../../../../contract/test-vectors/vault.json"), "utf8")) as {
  mrz: { name: string; text: string; today: string; result: unknown }[];
};

describe("MRZ", () => {
  it.each(vectors.mrz.map((v) => [v.name, v] as const))("matches the shared vector: %s", (_, v) => {
    expect(parseMrz(v.text, new Date(`${v.today}T00:00:00Z`))).toEqual(v.result);
  });

  it("computes ICAO check digits", () => {
    expect(checkDigit("L898902C3")).toBe(6);
    expect(checkDigit("740812")).toBe(2);
    expect(checkDigit("<<<<<<<<<<<<<<")).toBe(0);
  });
});

describe("OCR helpers", () => {
  it("finds dates in common layouts", () => {
    expect(findDates("Date of issue 05/03/2019 Date of expiry 04 MAR 2029")).toEqual(["2019-03-05", "2029-03-04"]);
    expect(findDates("Valid until 2031-11-30")).toEqual(["2031-11-30"]);
    expect(findDates("31/02/2020")).toEqual([]);
  });

  it("finds likely document numbers but not plain dates", () => {
    expect(findNumbers("Licence No. DL-0420110012345 issued 20190305")).toContain("DL0420110012345");
    expect(findNumbers("20190305")).toEqual([]);
  });
});

describe("templates", () => {
  it("uses country names and formats", () => {
    const pan = templateFor("tax_id", "IN");
    expect(pan.label).toBe("PAN card");
    expect(pan.expires).toBe(false);
    expect(numberLooksValid(pan, "abcde1234f")).toBe(true);
    expect(numberLooksValid(pan, "12345")).toBe(false);
    expect(numberLooksValid(templateFor("passport", "IN"), "X1234567")).toBeNull();
    expect(templateFor("national_id", "IN").label).toBe("Aadhaar");
    expect(numberLooksValid(templateFor("national_id", "IN"), "1234 5678 9012")).toBe(true);
  });

  it("maps MRZ issuing states", () => {
    expect(countryFromMrz("IND")).toBe("IN");
    expect(countryFromMrz("D<<")).toBe("DE");
    expect(countryFromMrz("UTO")).toBeUndefined();
  });
});

describe("expiry", () => {
  it("classifies documents", () => {
    const today = "2026-12-09";
    expect(expiryState({ lifetime: true, expiryDate: null }, 90, today)).toBe("lifetime");
    expect(expiryState({ lifetime: false, expiryDate: null }, 90, today)).toBe("none");
    expect(expiryState({ lifetime: false, expiryDate: "2026-12-08" }, 90, today)).toBe("expired");
    expect(expiryState({ lifetime: false, expiryDate: "2027-03-01" }, 90, today)).toBe("expiring");
    expect(expiryState({ lifetime: false, expiryDate: "2028-01-01" }, 90, today)).toBe("valid");
    expect(daysBetween("2026-12-09", "2027-01-08")).toBe(30);
    expect(lastFour("A 1234-5678")).toBe("•••• 5678");
    expect(lastFour("12")).toBeUndefined();
  });
});
