import { z } from "zod";
import { guardSubjectAccess } from "@/lib/auth/guard";
import { revealSensitive } from "@/lib/crypto";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

const BodySchema = z.object({
  field: z.enum(["pan", "aadhaar", "bank_account", "gross"]),
  reason: z.string().trim().min(10).max(500),
});

/**
 * POST { field, reason } → { value } once. Every attempt, allowed or denied, is written to
 * access_log by the audited read; roles without reveal rights get 403 after the denial is logged.
 */
export const POST = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    const employeeId = z.uuid().parse((await params).id);
    const body = BodySchema.parse(await request.json());
    // PRV-3: roles without reveal rights on this field are refused here and the attempt is logged.
    await guardSubjectAccess({
      session: ctx,
      subjectEmployeeId: employeeId,
      field: body.field,
      need: "reveal",
    });
    const value = await revealSensitive({
      supabase: ctx.supabase,
      actorId: ctx.employeeId,
      orgId: ctx.orgId,
      employeeId,
      field: body.field,
      reason: body.reason,
    });
    const response = ok({ value });
    response.headers.set("Cache-Control", "no-store");
    return response;
  },
);
