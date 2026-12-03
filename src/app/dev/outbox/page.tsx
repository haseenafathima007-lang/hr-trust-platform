import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getOutbox } from "@/lib/notify/console";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Dev outbox",
  robots: { index: false, follow: false },
};

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Kolkata",
});

/** Development only: every message the console notifier "sent", newest first, with working links. */
export default async function OutboxPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const session = await getSession();
  if (!session) redirect("/login");
  const messages = await getOutbox(session.orgId);
  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-semibold">Development outbox</h1>
      <p className="mt-1 text-slate-600">
        Messages sent by the console notifier for your organization. Not
        available in production.
      </p>
      {messages.length === 0 ? (
        <p className="mt-6 rounded-lg border border-slate-200 bg-white p-6">
          No messages yet.
        </p>
      ) : (
        <ol className="mt-6 space-y-3">
          {messages.map((m) => (
            <li
              key={m.id}
              className="rounded-lg border border-slate-200 bg-white p-4"
              data-recipient={m.recipient_employee_id}
            >
              <p className="text-sm text-slate-600">
                To {m.recipient_name ?? "unknown"} · {m.channel} ·{" "}
                {m.sent_at ? dateFormat.format(new Date(m.sent_at)) : ""}
              </p>
              <p className="mt-1 font-medium">{m.subject}</p>
              <p className="mt-1 break-words">{m.body}</p>
              {m.link_url ? (
                <a
                  href={m.link_url}
                  rel="noreferrer"
                  className="mt-2 inline-block break-all underline"
                >
                  Open link
                </a>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
