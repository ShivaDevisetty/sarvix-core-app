/**
 * Machine-readable zone (MRZ) parser for passports, visas and ID cards
 * (ICAO 9303: TD1 three lines of 30, TD2 two of 36, TD3 two of 44, and the
 * MRV-A/B visa layouts that share TD3/TD2 sizes). Runs on the device only.
 * Check digits are reported, not enforced: the person reviews every field
 * before saving. Mirrored in Dart; both run contract/test-vectors/vault.json "mrz".
 */

export type MrzResult = {
  format: "TD1" | "TD2" | "TD3";
  documentCode: string;
  issuingState: string;
  surname: string;
  givenNames: string;
  documentNumber: string;
  nationality: string;
  birthDate: string | null;
  sex: "M" | "F" | "X";
  expiryDate: string | null;
  optional: string;
  checks: { documentNumber: boolean; birthDate: boolean; expiryDate: boolean; composite: boolean | null };
  valid: boolean;
};

const value = (c: string) => (c === "<" ? 0 : /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 55);

export function checkDigit(text: string): number {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < text.length; i++) sum += value(text[i]) * weights[i % 3];
  return sum % 10;
}

const verify = (field: string, digit: string) => digit !== "<" && /\d/.test(digit) && checkDigit(field) === Number(digit);

/** OCR often reads letters in number positions; these fields hold only digits. */
const DIGITISE: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6", T: "7" };
const digits = (s: string) => s.replace(/[A-Z]/g, (c) => DIGITISE[c] ?? c);
/** And digits in letter-only positions (names, country codes). */
const LETTERISE: Record<string, string> = { "0": "O", "1": "I", "2": "Z", "5": "S", "6": "G", "8": "B" };
const letters = (s: string) => s.replace(/\d/g, (c) => LETTERISE[c] ?? c);

/** YYMMDD to ISO. Birth dates are never in the future; expiry dates are 20xx unless clearly old. */
function mrzDate(yymmdd: string, kind: "birth" | "expiry", today: Date): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = Number(yymmdd.slice(2, 4));
  const dd = Number(yymmdd.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const nowYY = today.getUTCFullYear() % 100;
  const century = kind === "birth" ? (yy > nowYY ? 1900 : 2000) : yy >= 70 ? 1900 : 2000;
  const d = new Date(Date.UTC(century + yy, mm - 1, dd));
  if (d.getUTCMonth() !== mm - 1) return null;
  return d.toISOString().slice(0, 10);
}

/** Without the "<<" separator the OCR misread the filler characters, so the names cannot be trusted. */
function names(field: string) {
  if (!field.includes("<<")) return { surname: "", givenNames: "" };
  const [surname, given = ""] = letters(field).split("<<");
  const clean = (s: string) => s.replace(/<+/g, " ").trim();
  return { surname: clean(surname), givenNames: clean(given) };
}

const sexOf = (c: string): MrzResult["sex"] => (c === "M" ? "M" : c === "F" ? "F" : "X");
const trimFill = (s: string) => s.replace(/<+$/g, "").replace(/</g, " ").trim();

/** Normalises OCR text into candidate MRZ lines. */
export function mrzLines(text: string): string[] {
  return text
    .toUpperCase()
    .replace(/[«‹＜]/g, "<")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, "").replace(/[^A-Z0-9<]/g, ""))
    .filter((l) => l.length >= 28 && (l.match(/</g)?.length ?? 0) >= 1);
}

const fit = (line: string, n: number) => (line.length >= n ? line.slice(0, n) : line.padEnd(n, "<"));

export function parseMrz(text: string, today = new Date()): MrzResult | null {
  const lines = mrzLines(text);
  // Find the best block: prefer TD3, then TD2, then TD1, by the line lengths seen.
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i];
    const b = lines[i + 1];
    if (a.length >= 42 && b.length >= 42) return parseTwoLine(fit(a, 44), fit(b, 44), "TD3", today);
    if (a.length >= 34 && b.length >= 34 && a.length <= 40) return parseTwoLine(fit(a, 36), fit(b, 36), "TD2", today);
    if (i + 2 < lines.length && a.length >= 28 && a.length <= 32) return parseTd1(fit(a, 30), fit(b, 30), fit(lines[i + 2], 30), today);
  }
  return null;
}

function parseTwoLine(l1: string, l2: string, format: "TD2" | "TD3", today: Date): MrzResult {
  const long = format === "TD3";
  const docNumber = l2.slice(0, 9);
  const docCheck = l2[9];
  const birth = digits(l2.slice(13, 19));
  const birthCheck = digits(l2[19]);
  const expiry = digits(l2.slice(21, 27));
  const expiryCheck = digits(l2[27]);
  const optional = long ? l2.slice(28, 42) : l2.slice(28, 35);
  const composite = long ? l2[43] : l2[35];
  const compositeText = long ? l2.slice(0, 10) + birth + birthCheck + expiry + expiryCheck + l2.slice(28, 43) : l2.slice(0, 10) + birth + birthCheck + expiry + expiryCheck + optional;
  // Visas (V) have no composite check digit.
  const isVisa = l1[0] === "V";
  const checks = {
    documentNumber: verify(docNumber, docCheck),
    birthDate: verify(birth, birthCheck),
    expiryDate: verify(expiry, expiryCheck),
    composite: isVisa ? null : verify(compositeText, digits(composite)),
  };
  return {
    format,
    documentCode: trimFill(l1.slice(0, 2)),
    issuingState: letters(trimFill(l1.slice(2, 5))),
    ...names(l1.slice(5)),
    documentNumber: trimFill(docNumber),
    nationality: letters(trimFill(l2.slice(10, 13))),
    birthDate: mrzDate(birth, "birth", today),
    sex: sexOf(l2[20]),
    expiryDate: mrzDate(expiry, "expiry", today),
    optional: trimFill(optional),
    checks,
    valid: checks.documentNumber && checks.birthDate && checks.expiryDate && checks.composite !== false,
  };
}

function parseTd1(l1: string, l2: string, l3: string, today: Date): MrzResult {
  const docNumber = l1.slice(5, 14);
  const birth = digits(l2.slice(0, 6));
  const expiry = digits(l2.slice(8, 14));
  const compositeText = l1.slice(5, 30) + birth + digits(l2[6]) + expiry + digits(l2[14]) + l2.slice(18, 29);
  const checks = {
    documentNumber: verify(docNumber, l1[14]),
    birthDate: verify(birth, digits(l2[6])),
    expiryDate: verify(expiry, digits(l2[14])),
    composite: verify(compositeText, digits(l2[29])),
  };
  return {
    format: "TD1",
    documentCode: trimFill(l1.slice(0, 2)),
    issuingState: letters(trimFill(l1.slice(2, 5))),
    ...names(l3),
    documentNumber: trimFill(docNumber),
    nationality: letters(trimFill(l2.slice(15, 18))),
    birthDate: mrzDate(birth, "birth", today),
    sex: sexOf(l2[7]),
    expiryDate: mrzDate(expiry, "expiry", today),
    optional: trimFill(l1.slice(15, 30) + l2.slice(18, 29)),
    checks,
    valid: checks.documentNumber && checks.birthDate && checks.expiryDate && checks.composite !== false,
  };
}
