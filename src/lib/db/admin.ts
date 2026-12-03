// Allowed importers are listed in AGENTS.md rule 2.
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env, publicEnv } from "@/lib/env";
import type { Database } from "./types";
export function createAdminClient() {
  return createClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
