import { IntegrityCards } from "@/components/privacy/IntegrityCards";
import { pageEmployeeContext } from "@/lib/employees/context";
import { checkLogIntegrity } from "@/lib/privacy/integrity";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Log integrity" };

/** PRV-6: admin page that recomputes the audit and access log hash chains. */
export default async function IntegrityPage() {
  const ctx = await pageEmployeeContext(["admin"]);
  const initial = await checkLogIntegrity(ctx.orgId);
  return (
    <main>
      <h1 className="text-2xl font-semibold">Log integrity</h1>
      <p className="mt-1 mb-5 max-w-3xl text-slate-600">
        Each log entry stores a fingerprint of its own content and of the entry
        before it, so changing or deleting any past entry breaks every
        fingerprint after it and shows up here.
      </p>
      <IntegrityCards initial={initial} />
    </main>
  );
}
