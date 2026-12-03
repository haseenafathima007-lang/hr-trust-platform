import { version } from "../../../../package.json";
import { ok, withHandler } from "@/lib/http";

// Public liveness endpoint. It accepts no input and checks no dependencies.
export const GET = withHandler(() =>
  ok({ status: "ok", version, db: "unknown" }),
);
