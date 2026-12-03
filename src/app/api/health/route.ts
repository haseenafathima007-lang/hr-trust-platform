import { version } from "../../../../package.json";
import { createServerClient } from "@/lib/db/server";
import { ok } from "@/lib/http";
export async function GET() {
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
}
