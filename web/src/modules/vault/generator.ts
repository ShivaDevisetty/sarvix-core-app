/**
 * Password and passphrase generator. Uses the platform CSPRNG with rejection
 * sampling (no modulo bias). The word list is contract/wordlist.txt, shared
 * with the Flutter app.
 */
import { WORDLIST } from "./wordlist.g";

export const WORDS: readonly string[] = WORDLIST;

export type PasswordOptions = {
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
};

export type PassphraseOptions = { words: number; separator: string; capitalize: boolean; addNumber: boolean };

export const DEFAULT_PASSWORD: PasswordOptions = { length: 20, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: true };
export const DEFAULT_PASSPHRASE: PassphraseOptions = { words: 6, separator: "-", capitalize: true, addNumber: true };

const SETS = {
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.?/~",
};
const AMBIGUOUS = /[Il1O0o]/g;

/** Uniform integer in [0, max). */
export function randomInt(max: number): number {
  if (max <= 0 || max > 2 ** 32) throw new RangeError("max out of range");
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

export function generatePassword(options: PasswordOptions = DEFAULT_PASSWORD): string {
  const sets = (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => options[k])
    .map((k) => (options.avoidAmbiguous ? SETS[k].replace(AMBIGUOUS, "") : SETS[k]));
  if (!sets.length) throw new Error("Choose at least one kind of character");
  const length = Math.min(128, Math.max(Math.max(8, sets.length), options.length));
  const all = sets.join("");
  // One from each chosen set, the rest from all, then shuffle.
  const chars = sets.map((s) => s[randomInt(s.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function generatePassphrase(options: PassphraseOptions = DEFAULT_PASSPHRASE): string {
  const count = Math.min(12, Math.max(4, options.words));
  const words = Array.from({ length: count }, () => {
    const w = WORDS[randomInt(WORDS.length)];
    return options.capitalize ? w[0].toUpperCase() + w.slice(1) : w;
  });
  if (options.addNumber) {
    const i = randomInt(count);
    words[i] = `${words[i]}${randomInt(10)}`;
  }
  return words.join(options.separator);
}

/** Bits of entropy the generator put in (not an estimate of a typed password). */
export function generatedBits(kind: "password", o: PasswordOptions): number;
export function generatedBits(kind: "passphrase", o: PassphraseOptions): number;
export function generatedBits(kind: "password" | "passphrase", o: PasswordOptions | PassphraseOptions): number {
  if (kind === "passphrase") {
    const p = o as PassphraseOptions;
    return p.words * Math.log2(WORDS.length) + (p.addNumber ? Math.log2(10 * p.words) : 0);
  }
  const p = o as PasswordOptions;
  const pool = (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => p[k])
    .reduce((n, k) => n + (p.avoidAmbiguous ? SETS[k].replace(AMBIGUOUS, "") : SETS[k]).length, 0);
  return pool ? p.length * Math.log2(pool) : 0;
}
