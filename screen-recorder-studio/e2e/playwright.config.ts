/**
 * Playwright E2E configuration for DistriDash Screen Studio.
 * Run against the built static bundle or Vite preview server when Playwright
 * browsers are installed (`npx playwright install chromium && npm run test:e2e`).
 */
export default {
  testDir: ".",
  testMatch: "**/*.spec.ts",
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.STUDIO_BASE_URL || "http://127.0.0.1:4173/tools/screen-recorder-studio/",
    trace: "on-first-retry",
    permissions: ["clipboard-read", "clipboard-write"],
  },
  webServer: {
    command: "npm run preview -- --port 4173 --strictPort",
    port: 4173,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
};
