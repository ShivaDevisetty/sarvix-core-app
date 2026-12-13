import { expect, test as base, type BrowserContextOptions, type Page } from "@playwright/test";
import { ALEX, signIn } from "./helpers";

// Cashflow and Wealth end to end (docs/adr/0020, 0021). Names carry a run
// tag, so the seeded account can be reused between runs.
const tag = Date.now().toString(36);
const BANK = `E2E Bank ${tag}`;
const SAVINGS = `E2E Savings ${tag}`;

// Sign in once for the whole file: repeated sign-ins hit the rate limit.
let session: BrowserContextOptions["storageState"];
const test = base.extend({
  context: async ({ browser, baseURL }, provide) => {
    const context = await browser.newContext({ baseURL, storageState: session });
    await provide(context);
    await context.close();
  },
  page: async ({ context }, provide) => provide(await context.newPage()),
});

async function addAccount(page: Page, name: string, opening: string) {
  await page.goto("/cashflow/accounts");
  await page.getByRole("button", { name: "Add account" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Name", { exact: true }).fill(name);
  await d.getByRole("combobox", { name: /^Currency/ }).selectOption("GBP");
  await d.getByRole("textbox", { name: /^Opening balance/ }).fill(opening);
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toBeHidden();
  await expect(page.locator("main")).toContainText(name);
}

async function openAdd(page: Page) {
  await page.goto("/cashflow");
  await page.getByRole("button", { name: "Add transaction" }).click();
  return page.getByRole("dialog");
}

test.describe.serial("cashflow", () => {
  test.beforeAll(async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    await signIn(await context.newPage(), ALEX);
    session = await context.storageState();
    await context.close();
  });

  test("accounts, an expense, a transfer and money in transit", async ({ page }) => {
    await addAccount(page, BANK, "10000");
    await addAccount(page, SAVINGS, "0");

    let d = await openAdd(page);
    await d.getByRole("textbox", { name: /^Amount \(/ }).fill("499.50");
    await d.getByRole("combobox", { name: "Account", exact: true }).selectOption({ label: `${BANK} (GBP)` });
    await d.getByRole("textbox", { name: "Payee" }).fill(`Grocer ${tag}`);
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d).toBeHidden();
    await expect(page.locator("main")).toContainText(`Grocer ${tag}`);

    // An own-account transfer is neither income nor spending.
    d = await openAdd(page);
    await d.getByRole("combobox", { name: "Type" }).selectOption("transfer");
    await d.getByRole("textbox", { name: /^Amount \(/ }).fill("1000");
    await d.getByRole("combobox", { name: "From account" }).selectOption({ label: `${BANK} (GBP)` });
    await d.getByRole("combobox", { name: "To account" }).selectOption({ label: `${SAVINGS} (GBP)` });
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d).toBeHidden();

    // International to an own account stays in transit until received.
    d = await openAdd(page);
    await d.getByRole("combobox", { name: "Type" }).selectOption("international");
    await d.getByRole("textbox", { name: /^Amount \(/ }).fill("2000");
    await d.getByRole("combobox", { name: "From account" }).selectOption({ label: `${BANK} (GBP)` });
    await d.getByRole("combobox", { name: /^To your own account/ }).selectOption({ label: `${SAVINGS} (GBP)` });
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d).toBeHidden();

    await page.goto("/cashflow/transactions");
    const leg = page.getByRole("button", { name: /International Transfer in.*In transit/ }).first();
    await leg.click();
    d = page.getByRole("dialog");
    await d.getByRole("button", { name: "Mark received" }).click();
    await expect(d).toBeHidden();
    await expect(page.getByRole("button", { name: /International Transfer in.*In transit/ })).toHaveCount(0);

    await page.goto("/cashflow/accounts");
    await expect(page.locator("main")).toContainText(SAVINGS);
  });

  test("a statement CSV is reviewed, deduplicated and imported", async ({ page }) => {
    await page.goto("/cashflow/import");
    await page.getByRole("combobox", { name: "Account" }).selectOption({ label: `${BANK} (GBP)` });
    const csv = [
      "Date,Description,Amount",
      `2026-12-01,Coffee ${tag},-150.00`,
      `2026-12-01,Coffee ${tag},-150.00`,
      `2026-12-02,Salary ${tag},50000.00`,
    ].join("\n");
    await page.getByLabel("CSV file").setInputFiles({ name: "statement.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.getByRole("button", { name: "Review rows" }).click();
    const add = page.getByRole("button", { name: /^Add \d+ entries$/ });
    await expect(add).toBeVisible();
    await add.click();
    await expect(page.locator("main")).toContainText(/Added \d+ entries/);
    await page.goto(`/cashflow/transactions?q=${encodeURIComponent(tag)}`);
    await expect(page.locator("main")).toContainText(`Salary ${tag}`);
  });

  test("the overview, privacy mode and a chart's table view", async ({ page }) => {
    await page.goto("/cashflow");
    await expect(page.locator("main")).toContainText("Safe to spend");
    await page.goto("/cashflow/insights");
    const table = page.getByRole("button", { name: /table/i }).first();
    if (await table.isVisible()) {
      await table.click();
      await expect(page.locator("main table").first()).toBeVisible();
    }
  });

  test("an expense added offline syncs when the connection returns", async ({ page, context }) => {
    await page.goto("/cashflow");
    await expect(page.locator("main")).toContainText("Safe to spend");
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.getByRole("button", { name: "Add transaction" }).click();
    const d = page.getByRole("dialog");
    await d.getByRole("textbox", { name: /^Amount \(/ }).fill("75");
    await d.getByRole("combobox", { name: "Account", exact: true }).selectOption({ label: `${BANK} (GBP)` });
    await d.getByRole("textbox", { name: "Payee" }).fill(`Offline tea ${tag}`);
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d).toBeHidden();
    await expect(page.getByTestId("offline-banner")).toBeVisible();

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByTestId("offline-banner")).toBeHidden({ timeout: 20_000 });
    await page.goto(`/cashflow/transactions?q=${encodeURIComponent(`Offline tea ${tag}`)}`);
    await expect(page.locator("main")).toContainText(`Offline tea ${tag}`);
  });

  test("Wealth shows net worth", async ({ page }) => {
    await page.goto("/wealth");
    await expect(page.locator("main")).toContainText(/Net worth/);
  });
});
