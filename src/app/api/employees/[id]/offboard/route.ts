import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";
import { scheduleOffboarding } from "@/lib/privacy/service";

type Params = { params: Promise<{ id: string }> };

/** POST { exitDate } (hr/admin): set the exit date and schedule access revocation and anonymization (PRV-5). */
export const POST = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(
      await scheduleOffboarding(ctx, (await params).id, await request.json()),
    );
  },
);
