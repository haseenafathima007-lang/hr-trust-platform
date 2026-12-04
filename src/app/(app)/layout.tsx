import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { navHref, navigation } from "@/lib/auth/nav";
import { logout } from "../(auth)/login/actions";
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <strong>{session.name}</strong>
        <Link
          href="/me"
          className="inline-flex min-h-11 items-center underline"
        >
          My profile
        </Link>
        <span className="rounded bg-slate-200 px-2">{session.role}</span>
        <form action={logout} className="ml-auto">
          <button className="min-h-11 px-1 underline">Sign out</button>
        </form>
      </header>
      <nav
        aria-label="Main"
        className="my-4 flex flex-wrap gap-x-4 gap-y-1 border-y py-2"
      >
        {navigation
          .filter((item) => item.roles.includes(session.role))
          .map((item) => (
            <Link
              className="inline-flex min-h-11 items-center px-1 underline"
              key={item.slug}
              href={navHref(item.slug)}
            >
              {item.label}
            </Link>
          ))}
        {process.env.NODE_ENV !== "production" ? (
          // Development outbox (ADR-008): HR and admins see every message, others only their own.
          <Link
            className="inline-flex min-h-11 items-center px-1 underline"
            href="/dev/outbox"
          >
            Outbox
          </Link>
        ) : null}
        {env.DEMO_MODE &&
        (session.role === "hr" || session.role === "admin") ? (
          <Link
            className="dev-only inline-flex min-h-11 items-center px-1 underline"
            href="/demo"
          >
            Demo controls
          </Link>
        ) : null}
      </nav>
      {children}
    </div>
  );
}
