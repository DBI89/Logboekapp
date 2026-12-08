import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const chromium = "/opt/pw-browsers/chromium";

/**
 * Browsertest van de portaalmodus op de Vite-build (.data/browser-dist), geserveerd als apps/logboek/index.html
 * zoals in het portaalartifact. Draai met `npm run e2e:portaal` (bouwt eerst).
 */
export default defineConfig({
  testDir: "tests/e2e-portaal",
  timeout: 90_000,
  workers: 1,
  use: {
    viewport: { width: 1280, height: 900 },
    launchOptions: existsSync(chromium) ? { executablePath: chromium } : {},
  },
});
