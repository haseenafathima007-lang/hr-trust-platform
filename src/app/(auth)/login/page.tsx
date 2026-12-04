import { login } from "./actions";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Sign in" };
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="mb-6 text-3xl font-semibold">Sign in</h1>
      <form action={login} className="grid gap-4">
        <label>
          Email
          <input
            required
            name="email"
            type="email"
            autoComplete="username"
            className="block w-full rounded border p-3"
          />
        </label>
        <label>
          Password
          <input
            required
            name="password"
            type="password"
            autoComplete="current-password"
            className="block w-full rounded border p-3"
          />
        </label>
        {error ? (
          <p role="alert">
            {error === "rate"
              ? "Too many sign-in attempts. Try again in 10 minutes."
              : "Unable to sign in. Check your email and password."}
          </p>
        ) : null}
        <button className="rounded bg-slate-900 p-3 text-white">Sign in</button>
      </form>
    </main>
  );
}
