import { PolicyEditor, PolicyToggle } from "@/components/leave/PolicyEditor";
import { PageHeader } from "@/components/ingest/ui";
import { listPolicies } from "@/lib/approvals/service";
import { pageEmployeeContext } from "@/lib/employees/context";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Leave policies" };

export default async function PoliciesPage() {
  const ctx = await pageEmployeeContext(["hr", "admin"]);
  const policies = await listPolicies(ctx);
  return (
    <main>
      <PageHeader
        title="Leave policies"
        description="Active rules run in priority order on every request. The first match decides."
      />
      <ol className="mb-8 space-y-3">
        {policies.map((p) => (
          <li
            key={p.id}
            className="rounded-lg border border-slate-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                <span className="mr-2 rounded bg-slate-100 px-2 py-0.5 text-sm">
                  Priority {p.priority}
                </span>
                {p.name}
              </p>
              <PolicyToggle
                id={p.id}
                active={p.active !== false}
                name={p.name}
              />
            </div>
            <pre className="mt-2 overflow-x-auto rounded bg-slate-50 p-2 text-xs">
              {JSON.stringify(p.rule, null, 2)}
            </pre>
            {!p.valid ? (
              <p className="mt-1 text-sm text-red-700">
                <span aria-hidden="true">⚠ </span>This rule does not match the
                schema and is ignored.
              </p>
            ) : null}
          </li>
        ))}
      </ol>
      <PolicyEditor />
    </main>
  );
}
