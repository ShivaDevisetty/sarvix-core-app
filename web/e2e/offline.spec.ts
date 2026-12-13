import { expect, test } from "@playwright/test";
import { ALEX, signIn } from "./helpers";

test("works offline and syncs when the connection returns", async ({ page, context }) => {
  await signIn(page, ALEX);
  await page.goto("/notes");
  await expect(page.locator("main")).toContainText("shopping list");
  await page.goto("/todo");
  await expect(page.locator("main")).toContainText("Water the plants");

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByRole("textbox", { name: "New task" }).fill("Offline task from Playwright");
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toContainText("Offline task from Playwright");
  await expect(page.getByTestId("offline-banner")).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByTestId("offline-banner")).toBeHidden({ timeout: 20_000 });
  await page.reload();
  await expect(page.locator("main")).toContainText("Offline task from Playwright");
});
