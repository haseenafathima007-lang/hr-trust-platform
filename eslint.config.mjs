import { defineConfig, globalIgnores } from "eslint/config";
import webVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

export default defineConfig([
  ...webVitals,
  ...typescript,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "tests/fixtures/lint/**",
  ]),
  {
    files: ["**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}"],
    ignores: [
      "src/jobs/**",
      "src/app/api/cron/**",
      "src/lib/audit/**",
      "src/lib/notify/**",
      "src/lib/actions/**",
      "scripts/**",
      "tests/integration/**",
      "src/lib/db/admin.ts",
    ],
    rules: {
      // AGENTS.md rule 2: service-role access bypasses RLS.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "^(?:@/lib/db/admin|\\.{1,2}/(?:.*/)?(?:lib/)?db/admin|\\.{1,2}/(?:.*/)?admin)(?:\\.[cm]?[jt]sx?)?$",
              message: "Use the signed-in user's Supabase client.",
            },
          ],
        },
      ],
    },
  },
]);
