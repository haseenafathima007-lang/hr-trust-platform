import type { LlmAdapter } from "./provider";

const handlers = new Map<string, LlmAdapter>();

export function registerMockHandler(task: string, handler: LlmAdapter) {
  handlers.set(task, handler);
  return () => {
    if (handlers.get(task) === handler) handlers.delete(task);
  };
}

export const mock: LlmAdapter = async (input) => {
  const handler =
    input.task === undefined ? undefined : handlers.get(input.task);
  if (!handler) throw new Error("No registered handler for the mock LLM task.");
  return handler(input);
};
