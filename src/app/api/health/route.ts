import { version } from "../../../../package.json";
import { createServerClient } from "@/lib/db/server";
import { ok, withHandler } from "@/lib/http";

/** GET (public, no input): database ping. 503 with status "error" when the database is down. */
export const GET = withHandler(async () => {
  let healthy = false;
  try {
    const { data, error } = await (
      await createServerClient()
    ).rpc("health_ping");
    healthy = !error && data === true;
  } catch {}
  return ok(
    { status: healthy ? "ok" : "error", version, db: healthy ? "ok" : "error" },
    healthy ? 200 : 503,
  );
});
