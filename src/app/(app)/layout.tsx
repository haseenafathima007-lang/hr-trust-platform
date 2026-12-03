import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { navigation } from "@/lib/auth/nav";
import { logout } from "../(auth)/login/actions";
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <div className="mx-auto max-w-5xl px-5 py-6">
      <header className="flex flex-wrap items-center gap-3">
        <strong>{session.name}</strong>
        <span className="rounded bg-slate-200 px-2">{session.role}</span>
        <form action={logout} className="ml-auto">
          <button className="underline">Sign out</button>
        </form>
      </header>
      <nav
        aria-label="Main"
        className="my-5 flex flex-wrap gap-4 border-y py-4"
      >
        {navigation
          .filter((item) => item.roles.includes(session.role))
          .map((item) => (
            <Link
              className="underline"
              key={item.slug}
              href={
                item.slug === "home"
                  ? "/home"
                  : "/coming-soon?section=" + item.slug
              }
            >
              {item.label}
            </Link>
          ))}
      </nav>
      {children}
    </div>
  );
}
