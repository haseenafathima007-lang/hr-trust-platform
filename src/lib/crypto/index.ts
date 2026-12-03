import "server-only";
import { z } from "zod";
import { readAuditedCiphertext } from "@/lib/audit";
import { AppError } from "@/lib/http";
import { decryptField } from "./fields";
export {
  encryptField,
  last4,
  hashForDuplicate,
  hashIdentifier,
} from "./fields";
export * from "./tokens";
export async function revealSensitive(
  input: Parameters<typeof readAuditedCiphertext>[0],
) {
  const args = z
    .object({
      actorId: z.uuid(),
      orgId: z.uuid(),
      employeeId: z.uuid(),
      field: z.enum(["pan", "aadhaar", "bank_account", "basic", "gross"]),
      reason: z.string().trim().min(10).max(500),
    })
    .parse(input);
  const result = await readAuditedCiphertext({
    ...args,
    supabase: input.supabase,
  });
  if (result.status === "denied")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  if (!result.cipher) throw new AppError("NOT_FOUND", "Field unavailable", 404);
  return decryptField(result.cipher);
}
