import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">HR Trust</h1>
      <p className="mt-4 text-lg text-slate-700">
        Turn scattered HR data into one trusted, protected employee record.
      </p>
      <Link
        href="/login"
        className="mt-8 inline-block rounded-lg bg-slate-900 px-5 py-3 font-medium text-white hover:bg-slate-700"
      >
        Sign in
      </Link>
    </main>
  );
}
