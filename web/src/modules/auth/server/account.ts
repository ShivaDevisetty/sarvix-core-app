import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { MeResponse } from "@/contract/me";
import { getMe } from "@/modules/settings/server/settings";
import { requireDb } from "@/server/db";
import { currentSession, type SessionUser } from "./session";

/** The signed-in account for this request, or undefined. Deduplicated per request. */
export const getAccount = cache(async (): Promise<MeResponse | undefined> => {
  const session = await currentSession();
  if (!session) return undefined;
  return getMe(requireDb(), session.user as SessionUser);
});

/**
 * For pages inside the app: sends signed-out visitors to sign-in and new
 * accounts to onboarding.
 */
export async function requireAccount(): Promise<MeResponse> {
  const account = await getAccount();
  if (!account) redirect("/auth/sign-in");
  if (!account.settings.onboardingCompleted) redirect("/onboarding");
  return account;
}
