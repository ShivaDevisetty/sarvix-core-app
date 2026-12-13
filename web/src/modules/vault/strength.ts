/**
 * Password strength, scored the same way on web and Flutter
 * (contract/test-vectors/vault.json "strength"). Deliberately simple and
 * explainable: an entropy estimate from length and character variety, with
 * penalties for well-known passwords, repeats, sequences and years.
 */

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: string; bits: number; warnings: string[] };

export const STRENGTH_LABELS = ["Very weak", "Weak", "Fair", "Strong", "Very strong"] as const;

/** Passwords found at the top of every breach list. Lower-case. */
export const COMMON_PASSWORDS = new Set([
  "123456", "password", "12345678", "qwerty", "123456789", "12345", "1234", "111111", "1234567", "dragon",
  "123123", "baseball", "abc123", "football", "monkey", "letmein", "696969", "shadow", "master", "666666",
  "qwertyuiop", "123321", "mustang", "1234567890", "michael", "654321", "superman", "1qaz2wsx", "7777777", "121212",
  "000000", "qazwsx", "123qwe", "killer", "trustno1", "jordan", "jennifer", "zxcvbnm", "asdfgh", "hunter",
  "buster", "soccer", "harley", "batman", "andrew", "tigger", "sunshine", "iloveyou", "welcome", "admin",
  "password1", "passw0rd", "princess", "starwars", "login", "solo", "qwerty123", "charlie", "aa123456", "donald",
]);

const SEQUENCES = ["abcdefghijklmnopqrstuvwxyz", "0123456789", "qwertyuiop", "asdfghjkl", "zxcvbnm"];

function hasSequence(lower: string): boolean {
  for (const seq of SEQUENCES) {
    const rev = [...seq].reverse().join("");
    for (let i = 0; i + 4 <= seq.length; i++) {
      if (lower.includes(seq.slice(i, i + 4)) || lower.includes(rev.slice(i, i + 4))) return true;
    }
  }
  return false;
}

export function estimateStrength(password: string): Strength {
  const chars = [...password];
  if (!chars.length) return { score: 0, label: STRENGTH_LABELS[0], bits: 0, warnings: ["Empty"] };
  const lower = password.toLowerCase();
  const warnings: string[] = [];

  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/[0-9]/.test(password)) pool += 10;
  if (/[\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(password)) pool += 33;
  if (chars.some((c) => c.codePointAt(0)! > 0x7e)) pool += 100;

  // Runs of one character count as at most two.
  let effective = 0;
  let run = 0;
  for (let i = 0; i < chars.length; i++) {
    run = i > 0 && chars[i] === chars[i - 1] ? run + 1 : 1;
    if (run <= 2) effective++;
  }
  let bits = effective * Math.log2(pool);

  if (COMMON_PASSWORDS.has(lower) || COMMON_PASSWORDS.has(lower.replace(/[^a-z0-9]/g, ""))) {
    bits = Math.min(bits, 10);
    warnings.push("This is one of the most common passwords");
  }
  if (new Set(chars).size === 1) {
    bits = 0;
    warnings.push("Repeats one character");
  } else if (effective < chars.length) {
    warnings.push("Has repeated characters");
  }
  if (hasSequence(lower)) {
    bits -= 15;
    warnings.push("Has a sequence such as 1234 or abcd");
  }
  if (/(19|20)\d\d/.test(password)) {
    bits -= 8;
    warnings.push("Has a year, which is easy to guess");
  }
  if (chars.length < 12) warnings.push("Use at least 12 characters");

  bits = Math.max(0, Math.round(bits * 10) / 10);
  let score = (bits < 40 ? 0 : bits < 55 ? 1 : bits < 70 ? 2 : bits < 90 ? 3 : 4) as Strength["score"];
  // Short passwords fall to offline guessing however varied they look.
  if (chars.length < 12 && score > 2) score = 2;
  return { score, label: STRENGTH_LABELS[score], bits, warnings };
}
