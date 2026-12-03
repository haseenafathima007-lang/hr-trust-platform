import { defineConfig } from "@playwright/test";

const url = "http://127.0.0.1:3100";
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: url },
  webServer: { command: "pnpm dev --hostname 127.0.0.1 --port 3100", url },
});
