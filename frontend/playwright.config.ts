import { defineConfig } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";

if (!process.env.E2E_ADMIN_PASSWORD)
  throw new Error(
    "Run through scripts/browser_tests.py with a disposable database.",
  );

if (
  process.env.NEXORA_DB_OWNER_PASSWORD ||
  process.env.POSTGRES_PASSWORD ||
  process.env.NEXORA_ENABLE_MIGRATIONS
)
  throw new Error(
    "Browser web servers must not inherit migration or cluster-owner credentials.",
  );

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [
    ["list"],
    ["json", { outputFile: process.env.E2E_REPORT_PATH ?? "../docs/evidence/browser-tests.json" }],
  ],
  use: {
    baseURL,
    browserName: "chromium",
    channel: "chrome",
    trace: "off",
    screenshot: "off",
  },
  webServer: process.env.E2E_EXTERNAL_SERVER === "1" ? undefined : [
    {
      command: `"${process.env.NEXORA_PYTHON}" ../backend/manage.py runserver 127.0.0.1:8000 --noreload`,
      url: "http://127.0.0.1:8000/api/v1/auth/csrf",
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: "npm run dev -- --port 5173 --strictPort",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
