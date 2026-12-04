import { defineConfig } from "@playwright/test";

const url = "http://127.0.0.1:3100";
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: url },
  webServer: { command: "pnpm dev --hostname 127.0.0.1 --port 3100", url },
  // The payroll check expects the freshly seeded data (run `pnpm db:reset` first); other specs add
  // employees and leave, so payroll runs first.
  projects: [
    { name: "payroll", testMatch: /payroll\.spec\.ts/ },
    {
      name: "app",
      testIgnore: /(payroll|demo)\.spec\.ts/,
      dependencies: ["payroll"],
    },
    // The full demo resets the database before each run, so it runs last and alone:
    // pnpm test:demo
    { name: "demo", testMatch: /demo\.spec\.ts/, dependencies: ["app"] },
  ],
});
