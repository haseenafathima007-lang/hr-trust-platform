import { getLlm } from "@/lib/ai";
import { registerMockHandler } from "@/lib/ai/mock";
import { LlmOutputError, type CompletionInput } from "@/lib/ai/provider";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";

const schema = z.object({ count: z.coerce.number() });
const input = { system: "Produce JSON", user: "Count", task: "count", schema };

beforeEach(() => vi.stubEnv("LLM_PROVIDER", "mock"));
afterEach(() => vi.unstubAllEnvs());

test("returns schema parsed mock output", async () => {
  const cleanup = registerMockHandler("count", async () => '{"count":"3"}');
  try {
    await expect(getLlm().completeJson(input)).resolves.toEqual({ count: 3 });
  } finally {
    cleanup();
  }
});

test("retries invalid output exactly once with validation feedback", async () => {
  const handler = vi.fn<(input: CompletionInput) => Promise<unknown>>(
    async () => ({}),
  );
  const cleanup = registerMockHandler("count", handler);
  try {
    await expect(getLlm().completeJson(input)).rejects.toBeInstanceOf(
      LlmOutputError,
    );
    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler).toHaveBeenLastCalledWith(
      expect.objectContaining({
        user: expect.stringContaining("Validation failed:"),
      }),
    );
  } finally {
    cleanup();
  }
});
