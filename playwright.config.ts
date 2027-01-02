import { defineConfig, devices } from "@playwright/test";

// Browser tests against a production build and the LOCAL Supabase. Start them with `npm run e2e`,
// which builds the app with the local addresses first. All but one only read data, so they can run in parallel.
const baseURL = process.env.APP_URL ?? "http://127.0.0.1:3100";
if (!["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname)) throw new Error("These tests run on this machine only");

const as = (who: "admin" | "technician") => ({ storageState: `test-results/auth/${who}.json` });
const visual = { testMatch: /visual\.spec\.ts/, dependencies: ["sign-in"] };

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results/e2e",
  preserveOutput: "failures-only",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 3,
  timeout: 30_000,
  reporter: [["list"], ["html", { open: "never", outputFolder: "test-results/report" }]],
  // One set of pictures, made in the Playwright Docker image, so fonts are the same on every computer.
  snapshotPathTemplate: "tests/e2e/screenshots/{projectName}/{arg}{ext}",
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: "disabled" } },
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "sign-in", testMatch: /sign-in\.setup\.ts/ },
    { name: "checks", testIgnore: /(visual|recycle-bin|lifecycle)\.spec\.ts|\.setup\.ts/, use: { ...devices["Desktop Chrome"] }, dependencies: ["sign-in"] },
    // Changes a record, so it waits for the tests that only read. Running this project runs those as well.
    { name: "changes", testMatch: /recycle-bin\.spec\.ts/, use: { ...devices["Desktop Chrome"] }, dependencies: ["checks"] },
    { name: "lifecycle", testMatch: /lifecycle\.spec\.ts/, use: { ...devices["Desktop Chrome"] }, dependencies: ["sign-in"] },
    { name: "visual-desktop", ...visual, use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 900 }, ...as("admin") } },
    { name: "visual-phone", ...visual, use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, ...as("admin") } },
  ],
  webServer: {
    command: `node node_modules/next/dist/bin/next start -H 127.0.0.1 -p ${new URL(baseURL).port}`,
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
