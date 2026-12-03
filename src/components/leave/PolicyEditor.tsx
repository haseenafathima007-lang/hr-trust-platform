"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DEFAULT_RULE, describeRuleErrors } from "@/lib/approvals/rules";

export function PolicyEditor() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [priority, setPriority] = useState("10");
  const [json, setJson] = useState(JSON.stringify(DEFAULT_RULE, null, 2));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(
    null,
  );

  const problems = useMemo(() => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch (e) {
      return [
        `Not valid JSON: ${e instanceof Error ? e.message : "check commas and quotes"}`,
      ];
    }
    return describeRuleErrors(parsed);
  }, [json]);

  async function save() {
    if (problems.length || name.trim().length < 3)
      return setMsg({
        kind: "error",
        text:
          name.trim().length < 3
            ? "Give the rule a name (3+ characters)."
            : "Fix the rule first.",
      });
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/policies", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        priority: Number(priority),
        rule: JSON.parse(json),
      }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return setMsg({
        kind: "error",
        text: b?.error?.message ?? "Could not save the rule.",
      });
    }
    setMsg({ kind: "ok", text: "Rule added." });
    setName("");
    router.refresh();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-4"
      aria-labelledby="new-rule"
    >
      <h2 id="new-rule" className="text-lg font-semibold">
        Add a rule
      </h2>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <label className="flex flex-col text-sm font-medium">
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 min-h-11 rounded-md border border-slate-300 px-3 font-normal"
          />
        </label>
        <label className="flex flex-col text-sm font-medium">
          Priority
          <input
            type="number"
            min={0}
            max={1000}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="mt-1 min-h-11 rounded-md border border-slate-300 px-3 font-normal"
          />
        </label>
      </div>
      <label className="flex flex-col text-sm font-medium">
        Rule (JSON)
        <textarea
          value={json}
          onChange={(e) => setJson(e.target.value)}
          rows={9}
          spellCheck={false}
          className="mt-1 rounded-md border border-slate-300 p-2 font-mono text-sm font-normal"
          aria-invalid={problems.length > 0}
          aria-describedby="rule-help rule-problems"
        />
      </label>
      <p id="rule-help" className="text-xs text-slate-600">
        action: &quot;auto_approve&quot; or &quot;route_to_hr&quot;. when (all
        optional): leaveTypes
        [&quot;CL&quot;,&quot;SL&quot;,&quot;EL&quot;,&quot;LOP&quot;], maxDays,
        requireBalance, maxTeamOnLeavePct (1–100), minNoticeDays. Lower priority
        runs first.
      </p>
      <div id="rule-problems" aria-live="polite">
        {problems.length ? (
          <ul className="list-disc pl-5 text-sm text-red-700">
            {problems.map((p) => (
              <li key={p}>
                <span aria-hidden="true">⚠ </span>
                {p}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-emerald-800">
            <span aria-hidden="true">✓ </span>Rule is valid.
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 rounded-md bg-slate-900 px-5 font-medium text-white disabled:opacity-50"
      >
        {busy ? "Saving…" : "Add rule"}
      </button>
      {msg ? (
        <p
          role={msg.kind === "error" ? "alert" : "status"}
          className={msg.kind === "error" ? "text-red-700" : "text-emerald-800"}
        >
          {msg.text}
        </p>
      ) : null}
    </form>
  );
}

export function PolicyToggle({
  id,
  active,
  name,
}: {
  id: string;
  active: boolean;
  name: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={active}
        disabled={busy}
        className="size-5"
        onChange={async (e) => {
          setBusy(true);
          await fetch(`/api/policies/${id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ active: e.target.checked }),
          }).catch(() => null);
          setBusy(false);
          router.refresh();
        }}
        aria-label={`${name} active`}
      />
      {active ? "Active" : "Off"}
    </label>
  );
}
