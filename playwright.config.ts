import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE_URL = `http://localhost:${PORT}`;
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://saveora:saveora@localhost:54321/saveora_test";

// The test runner (global setup and specs that persist data through module
// interfaces) and the app under test share the isolated test database, auth
// configuration, Feed Source configuration (fixture feeds written by the
// specs under e2e/.feeds/) and Deal Rules. The secret is a fixed test-only value, never a real one.
const sharedEnv = {
  SITE_URL: BASE_URL,
  BETTER_AUTH_URL: BASE_URL,
  BETTER_AUTH_SECRET: "e2e-test-only-secret-7Qm4Zr8Vx2Lp9Kd3Nh6Tw1Bc5Fj0GsYe",
  INGESTION_SOURCES_FILE: "e2e/fixtures/ingestion-sources.json",
  // PROVISIONAL Deal Rules for tests only; deployments use the owner-approved config/deal-rules.json.
  DEAL_RULES_FILE: "config/deal-rules.provisional.json",
};
process.env.DATABASE_URL = TEST_DATABASE_URL;
Object.assign(process.env, sharedEnv);

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    // Playwright starts the server before global setup has migrated the test
    // database, so wait for the port rather than a page that queries it.
    port: PORT,
    env: { DATABASE_URL: TEST_DATABASE_URL, ...sharedEnv },
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
