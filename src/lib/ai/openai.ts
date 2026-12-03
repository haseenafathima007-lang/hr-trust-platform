import { z } from "zod";
import { env } from "@/lib/env";
import type { LlmAdapter } from "./provider";

// HTTP adapter. Not called in tests.
export const openai: LlmAdapter = async ({ system, user, maxTokens }) => {
  if (!env.OPENAI_API_KEY || !env.OPENAI_MODEL)
    throw new Error("Set OPENAI_API_KEY and OPENAI_MODEL.");
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.OPENAI_MODEL,
      messages: [
        { role: "system", content: `${system}\nReturn only a JSON object.` },
        { role: "user", content: user },
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: maxTokens,
    }),
  });
  if (!response.ok)
    throw new Error(`OpenAI request failed (${response.status}).`);
  const result = z
    .object({
      choices: z.array(
        z.object({ message: z.object({ content: z.string().nullable() }) }),
      ),
    })
    .safeParse(await response.json());
  return result.success ? (result.data.choices[0]?.message.content ?? "") : "";
};
