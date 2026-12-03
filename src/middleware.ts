import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const publicRoute =
    ["/", "/login", "/api/health"].includes(path) ||
    ["/a/", "/api/cron/", "/api/actions/"].some((prefix) =>
      path.startsWith(prefix),
    );
  if (publicRoute) return NextResponse.next();
  let response = NextResponse.next({ request });
  const client = createServerClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(entries) {
          for (const c of entries) request.cookies.set(c.name, c.value);
          response = NextResponse.next({ request });
          for (const c of entries)
            response.cookies.set(c.name, c.value, {
              ...c.options,
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "lax",
            });
        },
      },
    },
  );
  const {
    data: { user },
  } = await client.auth.getUser();
  if (user) {
    const profile = await client.rpc("auth_org_id");
    if (!profile.error && profile.data) return response;
  }
  const denied = path.startsWith("/api/")
    ? NextResponse.json(
        { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
        { status: 401 },
      )
    : NextResponse.redirect(new URL("/login", request.url));
  for (const cookie of response.cookies.getAll()) denied.cookies.set(cookie);
  return denied;
}
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
