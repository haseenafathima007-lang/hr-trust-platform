"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/db/server";
export async function login(form: FormData) {
  const parsed = z
    .object({ email: z.email(), password: z.string().min(1).max(1024) })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect("/login?error=1");
  const { error } = await (
    await createServerClient()
  ).auth.signInWithPassword(parsed.data);
  if (error) redirect("/login?error=1");
  redirect("/home");
}
export async function logout() {
  const { error } = await (
    await createServerClient()
  ).auth.signOut({ scope: "local" });
  if (error) throw new Error("Sign out failed");
  redirect("/login");
}
