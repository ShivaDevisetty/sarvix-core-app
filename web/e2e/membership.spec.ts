import { expect, test } from "@playwright/test";
import { ADMIN, signIn } from "./helpers";

test("the plan preview comes before sign-up", async ({ page }) => {
  await page.goto("/auth/plans");
  await expect(page.getByTestId("plan-free")).toBeVisible();
  await expect(page.getByText("Paid plans are coming soon.")).toBeVisible();
  await page.getByTestId("continue-free").click();
  await expect(page).toHaveURL(/\/auth\/sign-up/);
  await expect(page).toHaveScreenshot("sign-up-after-plans.png");
});

test("the admin console asks for two-step verification first", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/admin");
  await expect(page.locator("main")).toContainText("Turn on two-step verification");
});
