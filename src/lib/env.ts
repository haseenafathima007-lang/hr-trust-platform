import { z } from "zod";

const required = z.string().min(1);
const base64Key = z
  .base64()
  .refine(
    (value) => Buffer.from(value, "base64").length === 32,
    "Expected 32 bytes encoded as base64",
  );
const optional = required.optional();
const publicSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: required,
});
const serverSchema = z.object({
  DEMO_PASSWORD: required,
  SUPABASE_SERVICE_ROLE_KEY: required,
  FIELD_ENCRYPTION_KEY: base64Key,
  FIELD_HASH_KEY: base64Key,
  ACTION_TOKEN_SECRET: base64Key,
  CRON_SECRET: required,
  // Demo only: divides the 24 h reminder and 48 h escalation thresholds (1440 → 1 and 2 minutes).
  APPROVAL_SLA_SCALE: z.coerce.number().positive().default(1),
  // Rate limits use X-Forwarded-For / X-Real-IP only when a trusted proxy sets them (it must
  // overwrite, not append, client-supplied values). Off: per-IP limits are skipped.
  TRUST_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  // Demo only: enables the hidden /demo controls for HR and admins. Off unless set to "true".
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  LLM_PROVIDER: z.enum(["mock", "openai", "anthropic"]),
  OPENAI_API_KEY: optional,
  OPENAI_MODEL: optional,
  ANTHROPIC_API_KEY: optional,
  ANTHROPIC_MODEL: optional,
  NOTIFY_PROVIDER: z.enum(["console", "smtp", "whatsapp"]),
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  SMTP_FROM: optional,
  WHATSAPP_API_URL: z.url().optional(),
  WHATSAPP_TOKEN: optional,
  WHATSAPP_PHONE_NUMBER_ID: optional,
});

function lazy<S extends z.ZodRawShape>(
  schema: z.ZodObject<S>,
  read: () => Record<string, string | undefined>,
): Readonly<z.output<z.ZodObject<S>>> {
  const values = {} as z.output<z.ZodObject<S>>;
  for (const key of Object.keys(schema.shape)) {
    Object.defineProperty(values, key, {
      enumerable: true,
      get() {
        const input = read();
        const field = schema.shape[key];
        const parsed = field && z.safeParse(field, input[key] || undefined);
        if (!parsed?.success) {
          const invalid = Object.keys(schema.shape).filter((name) => {
            const candidate = schema.shape[name];
            return (
              !candidate ||
              !z.safeParse(candidate, input[name] || undefined).success
            );
          });
          throw new Error(
            `Missing or invalid environment variables: ${invalid.join(", ")}`,
          );
        }
        return parsed.data;
      },
    });
  }
  return Object.freeze(values);
}

export const env = lazy(serverSchema, () => {
  if (typeof window !== "undefined")
    throw new Error("Server environment is unavailable in the browser");
  return {
    ...process.env,
    LLM_PROVIDER:
      process.env.LLM_PROVIDER ||
      (process.env.NODE_ENV === "test" ? "mock" : undefined),
    NOTIFY_PROVIDER:
      process.env.NOTIFY_PROVIDER ||
      (process.env.NODE_ENV === "test" ? "console" : undefined),
  };
});

export const publicEnv = lazy(publicSchema, () => ({
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
}));
