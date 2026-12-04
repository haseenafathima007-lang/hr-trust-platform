/**
 * Shown while this page loads. Only on pages that never call notFound(): a loading boundary streams
 * the response, which would turn a 404 into a 200.
 */
export default function Loading() {
  return (
    <main aria-busy="true" aria-label="Loading">
      <p className="sr-only" role="status">
        Loading…
      </p>
      <div className="skeleton mb-2 h-8 w-64 max-w-full" />
      <div className="skeleton mb-6 h-4 w-96 max-w-full" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-24" />
        ))}
      </div>
      <div className="skeleton mt-6 h-40" />
    </main>
  );
}
