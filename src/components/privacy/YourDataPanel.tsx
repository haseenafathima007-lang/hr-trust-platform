import { whoCanSee } from "@/lib/auth/permissions";
import { DATA_CATEGORIES } from "@/lib/privacy/purposes";
import { yearsText, type Retention } from "@/lib/privacy/retention";

function retentionText(kind: "personal" | "payroll" | "work", r: Retention) {
  if (kind === "payroll")
    return `Kept for ${yearsText(r.payrollYears)} after you leave (payroll records), linked only to your employee ID once your personal details are removed.`;
  if (kind === "personal")
    return `Removed ${yearsText(r.personalYears)} after you leave.`;
  return `Your name is replaced ${yearsText(r.personalYears)} after you leave; work history stays linked to your employee ID.`;
}

/** DPDP notice and purpose: each category, why we hold it, how long, and who can see it. */
export function YourDataPanel({ retention }: { retention: Retention }) {
  return (
    <section
      aria-labelledby="your-data"
      className="mt-8 rounded-lg border border-slate-200 bg-white"
    >
      <h2
        id="your-data"
        className="border-b border-slate-200 p-4 text-lg font-semibold"
      >
        Your data
      </h2>
      <dl className="divide-y divide-slate-100">
        {DATA_CATEGORIES.map((c) => (
          <div
            key={c.group}
            className="p-4 sm:grid sm:grid-cols-[12rem_1fr] sm:gap-4"
          >
            <dt>
              <span className="font-medium">{c.label}</span>
              <span className="mt-0.5 block text-sm text-slate-600">
                {c.examples}
              </span>
            </dt>
            <dd className="mt-2 space-y-1 text-sm sm:mt-0">
              <p>
                <span className="font-medium">Why: </span>
                {c.purpose}
              </p>
              <p>
                <span className="font-medium">How long: </span>
                {retentionText(c.retention, retention)}
              </p>
              <p>
                <span className="font-medium">Who can see it: </span>
                {whoCanSee(c.group).join("; ")}.
              </p>
            </dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-slate-200 p-4 text-sm text-slate-600">
        Every view, reveal and export of your identity, bank or salary details
        is recorded above, including attempts that were blocked. This page
        supports your rights under India&apos;s Digital Personal Data Protection
        Act 2023; it is not legal advice.
      </p>
    </section>
  );
}
