import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Registration policy (spec: Public Registration Control, Account Invitation
 * Verification). REGISTRATION_MODE:
 *   open   - anyone can sign up
 *   invite - a valid, unused invitation code is required (production default)
 *   closed - nobody can sign up
 */
export type RegistrationMode = "open" | "invite" | "closed";

export function registrationMode(): RegistrationMode {
  const value = process.env.REGISTRATION_MODE;
  if (value === "open" || value === "invite" || value === "closed") return value;
  return process.env.APP_ENV === "production" ? "invite" : "open";
}

/** The admin console's choice (AppConfig) wins over REGISTRATION_MODE (docs/adr/0017). */
export async function effectiveRegistrationMode(db: PrismaClient): Promise<RegistrationMode> {
  const row = await db.appConfig.findUnique({ where: { key: "main" }, select: { registration: true } }).catch(() => null);
  const value = row?.registration;
  if (value === "open" || value === "invite" || value === "closed") return value;
  return registrationMode();
}

export const hashInviteCode = (code: string) =>
  createHash("sha256").update(code.trim().toUpperCase()).digest("hex");

/** Creates an invitation and returns the plain code (shown once). */
export async function createInvitation(
  db: PrismaClient,
  options: { email?: string; expiresInDays?: number } = {},
): Promise<string> {
  const code = randomBytes(9).toString("base64url").toUpperCase();
  await db.invitation.create({
    data: {
      codeHash: hashInviteCode(code),
      email: options.email?.toLowerCase() ?? null,
      expiresAt: new Date(Date.now() + (options.expiresInDays ?? 14) * 86_400_000),
    },
  });
  return code;
}

/**
 * Atomically claims an invitation for `email`. Returns false if the code is
 * unknown, expired, already used, or reserved for another email.
 */
export async function claimInvitation(db: PrismaClient, code: string, email: string): Promise<boolean> {
  const result = await db.invitation.updateMany({
    where: {
      codeHash: hashInviteCode(code),
      usedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      OR: [{ email: null }, { email: email.toLowerCase() }],
    },
    data: { usedAt: new Date(), usedByEmail: email.toLowerCase() },
  });
  return result.count === 1;
}
