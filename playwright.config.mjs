// Runs tests/*.spec.mjs in Chromium against `wrangler dev`, which serves dist/ the way the
// Worker does: with _headers, and with 404.html for unknown pages. `npm run test:pages` builds
// dist/ first.
import { defineConfig, devices } from "@playwright/test";

const port = 8787;

export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.mjs",
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx wrangler dev --ip 127.0.0.1 --port ${port} --show-interactive-dev-session=false`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { WRANGLER_SEND_METRICS: "false" },
  },
});
