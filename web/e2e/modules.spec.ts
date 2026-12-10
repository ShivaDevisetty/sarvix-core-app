import { expect, test } from "@playwright/test";
import { ALEX, SAM, signIn } from "./helpers";

// One smoke check and one screenshot per module page.
const PAGES: Array<[string, string, RegExp]> = [
  ["home", "/home", /Today|My Day/],
  ["notes", "/notes", /shopping list/],
  ["todo", "/todo", /Water the plants/],
  ["calendar", "/calendar", /Calendar/],
  ["cashflow", "/cashflow", /Cashflow/],
  ["wealth", "/wealth", /Wealth/],
  ["files", "/files", /Files/],
  ["vault", "/vault", /Vault/],
  ["ids", "/ids", /IDs/],
  ["fitness", "/fitness", /Fitness/],
  ["travel", "/travel", /Travel/],
  ["journey", "/journey", /Journey/],
  ["settings", "/settings", /Settings/],
  ["membership", "/settings/membership", /Your plan: Free/],
  ["sync", "/settings/sync", /Sync and offline/],
];

test.describe("modules", () => {
  test.beforeEach(async ({ page }) => signIn(page, ALEX));

  for (const [name, path, text] of PAGES) {
    test(`${name} opens`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main")).toContainText(text);
      await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true, mask: [page.locator("time"), page.locator("[data-dynamic]")] });
    });
  }
});

test("accounts never see each other's data", async ({ page }) => {
  await signIn(page, SAM);
  await page.goto("/notes");
  await expect(page.locator("main")).toContainText("Sam's shopping list");
  await expect(page.locator("main")).not.toContainText("Alex's shopping list");
});
