import type { Metadata } from "next";
import { headers } from "next/headers";
import { NudgeForm } from "@/components/employees/NudgeForm";
import { LeaveDecisionForm } from "@/components/leave/LeaveDecisionForm";
import { getActionView } from "@/lib/actions/handlers";
import { allow, ipKey, keysOf } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "HR Trust",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const MESSAGES = {
  invalid: [
    "This link is not valid",
    "Check that you opened the whole link from your message.",
  ],
  expired: [
    "This link has expired",
    "Links work for 72 hours. You will get a new one, or you can update your details after signing in.",
  ],
  used: [
    "This link has already been used",
    "Thank you, we already have your answer. Each link works once.",
  ],
  revoked: [
    "This link is no longer active",
    "A newer link may have replaced it. Check your latest message.",
  ],
  limited: ["Too many attempts", "Please wait a few minutes and try again."],
} as const;

function Notice({ kind }: { kind: keyof typeof MESSAGES }) {
  const [title, text] = MESSAGES[kind];
  return (
    <div role="status">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-3 text-slate-700">{text}</p>
    </div>
  );
}

/** No-login action page. Viewing never uses up the link; only the POST does. */
export default async function ActionPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const view = allow(
    "actionView",
    keysOf(ipKey(await headers()), `token:${token.slice(0, 16)}`),
  )
    ? await getActionView(token)
    : ({ state: "limited" } as const);
  let content;
  if (view.state !== "ok") {
    content = <Notice kind={view.state} />;
  } else {
    switch (view.purpose) {
      case "nudge":
        content = (
          <NudgeForm
            token={token}
            field={view.field}
            label={view.label}
            masked={view.masked}
            firstName={view.firstName}
            needsApproval={view.needsApproval}
          />
        );
        break;
      case "approve":
      case "reject":
        content = (
          <LeaveDecisionForm token={token} purpose={view.purpose} view={view} />
        );
        break;
    }
  }
  return <main className="mx-auto max-w-lg px-4 py-10">{content}</main>;
}
