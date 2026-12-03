import { performAction } from "@/lib/actions/handlers";
import { clientIp, rateLimit } from "@/lib/actions/rate-limit";
import { fail, ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ token: string }> };

const STATUS = {
  CONFLICT: 409,
  INVALID: 404,
  EXPIRED: 410,
  REVOKED: 410,
  USED: 409,
  VALIDATION_FAILED: 422,
  UNSUPPORTED: 422,
} as const;

/** POST { choice, newValue?, note? } from a no-login action link. */
export const POST = withHandler(
  async (request: Request, { params }: Params) => {
    if (!rateLimit(`action:${clientIp(request.headers)}`))
      return fail(
        "RATE_LIMITED",
        "Too many attempts. Try again in a few minutes.",
        429,
      );
    const result = await performAction(
      (await params).token,
      await request.json(),
    );
    const response = result.ok
      ? ok(result)
      : fail(result.code, result.message, STATUS[result.code]);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  },
);
