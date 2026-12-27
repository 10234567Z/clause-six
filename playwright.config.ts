import { defineConfig } from "@playwright/test";

// npm run build:pages && npm run test:web, or set PLAYWRIGHT_BASE_URL to a running site.
const external = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = (external || "http://127.0.0.1:4173/clause-six").replace(/\/?$/, "/");

export default defineConfig({
  testDir: "./tests/web",
  workers: 1,
  forbidOnly: !!process.env.CI,
  use: { baseURL, browserName: "chromium", reducedMotion: "reduce" },
  webServer: external ? undefined : { command: "node scripts/serve.mjs", url: baseURL },
});
