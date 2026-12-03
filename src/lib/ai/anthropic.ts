import { z } from "zod";
import { env } from "@/lib/env";
import type { LlmAdapter } from "./provider";

// HTTP adapter. Not called in tests.
export const anthropic: LlmAdapter = async ({ system, user, maxTokens }) => {
  if (!env.ANTHROPIC_API_KEY || !env.ANTHROPIC_MODEL)
    throw new Error("Set ANTHROPIC_API_KEY and ANTHROPIC_MODEL.");
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL,
      system: `${system}\nReturn only JSON without Markdown fences.`,
      messages: [{ role: "user", content: user }],
      max_tokens: maxTokens ?? 1024,
    }),
  });
  if (!response.ok)
    throw new Error(`Anthropic request failed (${response.status}).`);
  const result = z
    .object({
      content: z.array(
        z.object({ type: z.string(), text: z.string().optional() }),
      ),
    })
    .safeParse(await response.json());
  return result.success
    ? result.data.content
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("")
    : "";
};
