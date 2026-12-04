"use client";

/** Last-resort boundary (errors in the root layout). Plain HTML: the layout may be what failed. */
export default function GlobalError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          padding: "2rem",
          maxWidth: "36rem",
          margin: "0 auto",
        }}
      >
        <h1>HR Trust is having trouble</h1>
        <p>Your data is safe. Please try again in a moment.</p>
        <button
          type="button"
          onClick={reset}
          style={{ minHeight: "44px", padding: "0 1rem" }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
