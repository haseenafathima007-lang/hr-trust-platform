import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-slate-700">
        The page does not exist, or you do not have access to it.
      </p>
      <Link
        href="/home"
        className="mt-4 inline-flex min-h-11 items-center underline"
      >
        Go to home
      </Link>
    </main>
  );
}
