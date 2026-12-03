import { env } from "@/lib/env";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

test("reports missing server variables when accessed", () => {
  vi.stubEnv("CRON_SECRET", undefined);
  expect(() => env.CRON_SECRET).toThrow(
    /Missing or invalid environment variables:.*CRON_SECRET/,
  );
});

test("uses offline provider defaults in tests", () => {
  vi.stubEnv("LLM_PROVIDER", undefined);
  vi.stubEnv("NOTIFY_PROVIDER", undefined);
  expect(env.LLM_PROVIDER).toBe("mock");
  expect(env.NOTIFY_PROVIDER).toBe("console");
});
