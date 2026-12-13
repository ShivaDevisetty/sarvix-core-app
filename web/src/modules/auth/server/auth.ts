import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { bearer, twoFactor } from "better-auth/plugins";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { isBreachedPassword } from "./breached-password";
import { sendMail } from "./mail";
import { passwordChangedEmail, resetPasswordEmail, verificationEmail } from "./mail/templates";
import { claimInvitation, effectiveRegistrationMode } from "./registration";

/** Signing secret. Production must set BETTER_AUTH_SECRET (32+ random bytes). */
function authSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (secret) return secret;
  if (process.env.APP_ENV === "production") throw new Error("BETTER_AUTH_SECRET is not set");
  return "sarvix-local-development-secret-not-for-production";
}

/** Endpoints that set a password, and the body field that carries it. */
const PASSWORD_FIELDS: Record<string, string> = {
  "/sign-up/email": "password",
  "/reset-password": "newPassword",
  "/change-password": "newPassword",
};

export const AUTH_LIMITS = {
  minPasswordLength: 10,
  maxPasswordLength: 128,
} as const;

/**
 * Account authentication (docs/adr/0011). Separate from Vault keys: nothing
 * here can unlock Vault data (spec: Account Authentication Separation).
 */
export function createAuth(db: PrismaClient) {
  const rateLimited = process.env.RATE_LIMIT !== "off";
  return betterAuth({
    appName: "Sarvix Core",
    secret: authSecret(),
    baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    trustedOrigins: (process.env.TRUSTED_ORIGINS ?? "").split(",").filter(Boolean),
    database: prismaAdapter(db, { provider: "postgresql" }),
    telemetry: { enabled: false },

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: AUTH_LIMITS.minPasswordLength,
      maxPasswordLength: AUTH_LIMITS.maxPasswordLength,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user, url }) => {
        await sendMail({ to: user.email, ...resetPasswordEmail(user.name, url) });
      },
      onPasswordReset: async ({ user }) => {
        await sendMail({ to: user.email, ...passwordChangedEmail(user.name) });
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await sendMail({ to: user.email, ...verificationEmail(user.name, url) });
      },
    },

    user: {
      deleteUser: { enabled: true },
    },

    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // refresh expiry at most daily
      freshAge: 60 * 10, // sensitive actions need a sign-in within 10 minutes
      // No cookie cache: a revoked session must stop working immediately
      // (spec: Session Revocation Enforcement).
    },

    advanced: {
      // Client IP for rate limits and the device list. In production only
      // Cloudflare's own header is trusted (it overwrites any client value);
      // X-Forwarded-For can be forged and is used for local runs and tests only.
      ipAddress: {
        ipAddressHeaders: process.env.APP_ENV === "production" ? ["cf-connecting-ip"] : ["x-forwarded-for"],
      },
    },

    rateLimit: {
      enabled: rateLimited,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60 * 10, max: 5 },
        "/request-password-reset": { window: 60 * 10, max: 3 },
        "/send-verification-email": { window: 60 * 10, max: 3 },
        "/two-factor/verify-totp": { window: 60, max: 5 },
        "/two-factor/verify-backup-code": { window: 60, max: 5 },
      },
    },

    hooks: {
      // Reject passwords found in known breaches (spec: breach check).
      before: createAuthMiddleware(async (ctx) => {
        if (process.env.HIBP === "off") return;
        const field = PASSWORD_FIELDS[ctx.path];
        const password = field ? (ctx.body as Record<string, unknown> | undefined)?.[field] : undefined;
        if (typeof password === "string" && (await isBreachedPassword(password))) {
          throw new APIError("BAD_REQUEST", {
            message: "This password has appeared in a data breach. Choose a different one.",
            code: "PASSWORD_COMPROMISED",
          });
        }
      }),
      // Tell the owner when their password changes (spec: security alerts).
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/change-password") return;
        if (isAPIError(ctx.context.returned)) return;
        const user = ctx.context.session?.user;
        if (user) await sendMail({ to: user.email, ...passwordChangedEmail(user.name) });
      }),
    },

    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const mode = await effectiveRegistrationMode(db);
            if (mode === "open") return;
            // 400, not 403: Better Auth turns a 403 here into a generic
            // "check your email" success to hide which emails exist, which
            // would also hide this rejection from a genuine applicant.
            if (mode === "closed") {
              throw new APIError("BAD_REQUEST", {
                message: "Registration is currently closed.",
                code: "REGISTRATION_CLOSED",
              });
            }
            const body = (ctx?.body ?? {}) as { inviteCode?: unknown };
            const code = typeof body.inviteCode === "string" ? body.inviteCode : "";
            if (!code || !(await claimInvitation(db, code, user.email))) {
              throw new APIError("BAD_REQUEST", {
                message: "A valid invitation is required to create an account.",
                code: "INVITATION_REQUIRED",
              });
            }
          },
          after: async (user) => {
            await db.userSettings.create({ data: { userId: user.id } });
          },
        },
      },
      // An account an admin turned off can't sign in (docs/adr/0017).
      session: {
        create: {
          before: async (session) => {
            const user = await db.user.findUnique({ where: { id: session.userId }, select: { disabledAt: true } });
            if (user?.disabledAt) {
              throw new APIError("FORBIDDEN", { message: "This account has been turned off. Contact support.", code: "ACCOUNT_DISABLED" });
            }
          },
        },
      },
    },

    plugins: [
      twoFactor({ issuer: "Sarvix Core" }),
      bearer(), // Flutter sends the session token as `Authorization: Bearer`
      nextCookies(), // must stay last
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let cached: Auth | undefined;

export function getAuth(): Auth {
  if (cached) return cached;
  const db = getDb();
  if (!db) throw new Error("DATABASE_URL is not set");
  cached = createAuth(db);
  return cached;
}
