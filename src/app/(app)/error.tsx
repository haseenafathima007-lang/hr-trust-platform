"use client";

import Link from "next/link";

/** Friendly error boundary for signed-in pages: no technical details, a retry, and a way home. */
export default function AppError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <main>
      <div
        role="alert"
        className="rounded-lg border border-amber-300 bg-amber-50 p-6"
      >
        <h1 className="text-xl font-semibold">
          Something went wrong on this page
        </h1>
        <p className="mt-2 text-slate-700">
          Your data is safe. Try again, and if it keeps happening, go back to
          the home page.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={reset}
            className="min-h-11 rounded-md bg-slate-900 px-4 font-medium text-white"
          >
            Try again
          </button>
          <Link
            href="/home"
            className="inline-flex min-h-11 items-center rounded-md border border-slate-400 px-4 font-medium"
          >
            Go to home
          </Link>
        </div>
      </div>
    </main>
  );
}
