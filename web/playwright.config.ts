import { defineConfig, devices } from "@playwright/test";

// End-to-end checks for the TEST workflow (docs/adr/0019). Runs against a
// server started from a production build (`next start`) and a database filled
// by `pnpm seed:test`, never against production.
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "e2e",
  outputDir: "e2e/.results",
  snapshotPathTemplate: "e2e/__screenshots__/{projectName}/{testFilePath}/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "e2e/.report" }], ["json", { outputFile: "e2e/.report/results.json" }]] : "list",
  // A missing baseline is written (and uploaded as an artifact) instead of
  // failing; commit it from the artifact to start comparing.
  updateSnapshots: "missing",
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled" } },
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "pnpm start", url: `${baseURL}/api/v1/health`, reuseExistingServer: true, timeout: 120_000 },
});
