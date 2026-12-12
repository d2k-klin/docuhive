import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// Offline hydration needs production assets; next dev's on-demand chunks are not cacheable.
export default defineConfig({
  ...base,
  projects: process.env.DOCUHIVE_MOBILE_BROWSERS
    ? [
        ...(base.projects ?? []),
        { name: "iPhone WebKit", use: devices["iPhone 13"] },
        { name: "Android Chromium", use: devices["Pixel 7"] },
      ]
    : base.projects,
  testDir: "tests/capture",
  use: { ...base.use, baseURL: "http://127.0.0.1:3135" },
  webServer: {
    command: "npm run start -- --port 3135",
    url: "http://127.0.0.1:3135/capture",
    reuseExistingServer: false,
    timeout: 60000,
  },
});
