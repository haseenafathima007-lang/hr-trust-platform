import { env } from "@/lib/env";
import { anthropic } from "./anthropic";
import { mock } from "./mock";
import { openai } from "./openai";
import { createProvider } from "./provider";

const adapters = { mock, openai, anthropic };

export function getLlm() {
  return createProvider(adapters[env.LLM_PROVIDER]);
}
