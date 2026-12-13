import { expect, type Page } from "@playwright/test";

/** Seeded by `pnpm seed:test`; the password comes from SEED_PASSWORD. */
export const ALEX = "alex@example.test";
export const SAM = "sam@example.test";
export const ADMIN = "admin@example.test";

export async function signIn(page: Page, email: string) {
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error("Set SEED_PASSWORD to the value used by pnpm seed:test");
  await page.goto("/auth/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/home/);
}
