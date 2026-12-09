import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const chromium = "/opt/pw-browsers/chromium";

// Test van de lichte HTML-versie: opent licht/dist/ontwerp-logboek.html direct, zonder server.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  use: {
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
    launchOptions: existsSync(chromium) ? { executablePath: chromium } : {},
  },
});
