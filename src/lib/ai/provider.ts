import type { z } from "zod";

export interface CompletionInput {
  system: string;
  user: string;
  task?: string;
  maxTokens?: number;
}

export interface LlmProvider {
  completeJson<T>(args: CompletionInput & { schema: z.ZodType<T> }): Promise<T>;
}

export type LlmAdapter = (args: CompletionInput) => Promise<unknown>;

export class LlmOutputError extends Error {
  constructor() {
    super("The model returned invalid JSON or failed schema validation twice.");
    this.name = "LlmOutputError";
  }
}

export function createProvider(adapter: LlmAdapter): LlmProvider {
  return {
    async completeJson({ schema, ...input }) {
      let request = input;
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await adapter(request);
        let value = response;
        let feedback = "Return valid JSON.";
        try {
          if (typeof response === "string") value = JSON.parse(response);
          const result = schema.safeParse(value);
          if (result.success) return result.data;
          feedback = result.error.issues.map((issue) => issue.code).join(", ");
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
        }
        request = {
          ...input,
          user: `${input.user}\nValidation failed: ${feedback}`,
        };
      }
      throw new LlmOutputError();
    },
  };
}
