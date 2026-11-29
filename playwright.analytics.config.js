const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests/e2e/analytics",
  testMatch: "**/*.e2e.cjs",
  fullyParallel: true,
  workers: 1,
  retries: 0,
  timeout: 600_000,
  expect: { timeout: 15_000 },
  outputDir: "test-results/analytics",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/analytics", open: "never" }],
    ["json", { outputFile: "test-results/analytics-results.json" }],
  ],
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    baseURL: "http://127.0.0.1:5000",
    serviceWorkers: "block",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
});
