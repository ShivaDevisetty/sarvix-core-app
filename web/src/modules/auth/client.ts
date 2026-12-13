"use client";

import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  plugins: [
    // The sign-in form routes to /auth/two-factor when the response asks for it.
    twoFactorClient(),
  ],
});

/** Better Auth error codes mapped to plain-language messages. */
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match an account.",
  EMAIL_NOT_VERIFIED: "Confirm your email first. We've sent you a new link.",
  PASSWORD_TOO_SHORT: "Use at least 10 characters.",
  PASSWORD_TOO_LONG: "Use at most 128 characters.",
  PASSWORD_COMPROMISED: "This password has appeared in a data breach. Choose a different one.",
  INVALID_TOKEN: "This link has expired or was already used. Request a new one.",
  INVALID_PASSWORD: "That password is not correct.",
  INVITATION_REQUIRED: "A valid invitation code is required to create an account.",
  REGISTRATION_CLOSED: "Registration is currently closed.",
  INVALID_CODE: "That code is not correct.",
  INVALID_TWO_FACTOR_COOKIE: "Your sign-in attempt expired. Sign in again.",
};

export function errorMessage(error: { code?: string; message?: string; status?: number } | null | undefined): string {
  if (!error) return "";
  if (error.status === 429) return "Too many attempts. Wait a minute and try again.";
  return (error.code && MESSAGES[error.code]) || error.message || "Something went wrong. Try again.";
}
