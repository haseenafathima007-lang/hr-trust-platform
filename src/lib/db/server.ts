import "server-only";
import { cookies } from "next/headers";
import { createServerClient as createSSR } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import type { Database } from "./types";
export async function createServerClient() {
  const jar = await cookies();
  return createSSR<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll(entries) {
          for (const { name, value, options } of entries) {
            try {
              jar.set(name, value, {
                ...options,
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax",
              });
            } catch (error) {
              if (!(
                error instanceof Error &&
                error.message.includes("Cookies can only be modified")
              ))
                throw error;
            }
          }
        },
      },
    },
  );
}
