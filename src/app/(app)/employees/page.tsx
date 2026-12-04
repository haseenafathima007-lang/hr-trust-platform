import Link from "next/link";
import { FreshnessBadge } from "@/components/employees/FreshnessBadge";
import { PageHeader } from "@/components/ingest/ui";
import { pageEmployeeContext } from "@/lib/employees/context";
import { ListQuerySchema, listEmployees } from "@/lib/employees/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Employees" };

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await pageEmployeeContext(["manager", "hr", "payroll", "admin"]);
  const parsed = ListQuerySchema.safeParse(await searchParams);
  const filters = parsed.success ? parsed.data : {};
  const { employees, departments } = await listEmployees(ctx, filters);
  const staff = ctx.role === "hr" || ctx.role === "admin";
  return (
    <main>
      <PageHeader
        title="Employees"
        description={`${employees.length} record${employees.length === 1 ? "" : "s"} you can see.`}
        action={
          staff ? (
            <Link
              href="/change-requests"
              className="inline-flex min-h-11 items-center underline"
            >
              Change requests
            </Link>
          ) : null
        }
      />
      <form
        method="get"
        className="mb-5 flex flex-wrap items-end gap-3"
        role="search"
      >
        <label className="flex min-w-0 flex-1 flex-col text-sm font-medium">
          Search name or code
          <input
            name="query"
            defaultValue={filters.query ?? ""}
            className="mt-1 min-h-11 rounded-md border border-slate-300 px-3 font-normal"
          />
        </label>
        <label className="flex flex-col text-sm font-medium">
          Department
          <select
            name="department"
            defaultValue={filters.department ?? ""}
            className="mt-1 min-h-11 rounded-md border border-slate-300 bg-white px-2 font-normal"
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <button className="min-h-11 rounded-md bg-slate-900 px-4 font-medium text-white">
          Search
        </button>
      </form>
      {employees.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6">
          No employees match.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {employees.map((e) => (
            <li
              key={e.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3"
            >
              <div className="min-w-0 flex-1">
                <Link
                  href={`/employees/${e.id}`}
                  className="inline-flex min-h-11 items-center font-medium underline"
                >
                  {e.fullName}
                </Link>
                <p className="text-sm text-slate-600">
                  {[e.employeeCode, e.department, e.designation]
                    .filter(Boolean)
                    .join(" · ")}
                  {e.status === "exited" ? " · Exited" : ""}
                </p>
              </div>
              <FreshnessBadge score={e.score} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
