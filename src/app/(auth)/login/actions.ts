"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { blocked, hit, ipKey, keysOf } from "@/lib/rate-limit";
import { createServerClient } from "@/lib/db/server";
export async function login(form: FormData) {
  const parsed = z
    .object({ email: z.email(), password: z.string().min(1).max(1024) })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect("/login?error=1");
  // At most 10 failed attempts per 10 minutes per IP and per email (SECURITY_MODEL §4.6).
  // Without a trusted client IP, a global cap on failures limits spraying across accounts.
  const ip = ipKey(await headers());
  const keys = keysOf(ip, `email:${parsed.data.email.toLowerCase()}`);
  if (
    keys.some((k) => blocked("login", k)) ||
    (!ip && blocked("loginGlobal", "all"))
  )
    redirect("/login?error=rate");
  const { error } = await (
    await createServerClient()
  ).auth.signInWithPassword(parsed.data);
  if (error) {
    for (const k of keys) hit("login", k);
    if (!ip) hit("loginGlobal", "all");
    redirect("/login?error=1");
  }
  redirect("/home");
}
export async function logout() {
  const { error } = await (
    await createServerClient()
  ).auth.signOut({ scope: "local" });
  if (error) throw new Error("Sign out failed");
  redirect("/login");
}
