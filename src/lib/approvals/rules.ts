import { z } from "zod";

/** Policy rule JSON (policy_rules.rule). The database evaluates the same shape in leave_rule_matches(). */
export const PolicyRuleSchema = z
  .object({
    action: z.enum(["auto_approve", "route_to_hr"]),
    when: z
      .object({
        leaveTypes: z
          .array(z.enum(["CL", "SL", "EL", "LOP"]))
          .min(1)
          .optional(),
        maxDays: z.number().positive().max(366).optional(),
        requireBalance: z.boolean().optional(),
        maxTeamOnLeavePct: z.number().gt(0).max(100).optional(),
        minNoticeDays: z.number().int().min(0).max(365).optional(),
      })
      .strict(),
  })
  .strict();
export type PolicyRule = z.infer<typeof PolicyRuleSchema>;

/** APR-2 default: casual leave, 1 day or less, enough balance, under 30% of the team away. */
export const DEFAULT_RULE: PolicyRule = {
  action: "auto_approve",
  when: {
    leaveTypes: ["CL"],
    maxDays: 1,
    requireBalance: true,
    maxTeamOnLeavePct: 30,
  },
};

export interface RuleContext {
  leaveTypeCode: string;
  days: number;
  balance: number | null;
  /** Active employees sharing the requester's manager, including the requester. */
  teamSize: number;
  /** Most teammates (excluding the requester) already on approved leave on any day of the range. */
  teamOnLeaveThatDay: number;
  /** Days from today (IST) to the start date. */
  noticeDays: number;
}

export function ruleMatches(rule: PolicyRule, ctx: RuleContext): boolean {
  const w = rule.when;
  if (w.leaveTypes && !w.leaveTypes.includes(ctx.leaveTypeCode as never))
    return false;
  if (w.maxDays !== undefined && ctx.days > w.maxDays) return false;
  if (w.requireBalance && (ctx.balance === null || ctx.balance < ctx.days))
    return false;
  if (w.maxTeamOnLeavePct !== undefined) {
    if (ctx.teamSize <= 0) return false;
    if ((ctx.teamOnLeaveThatDay * 100) / ctx.teamSize >= w.maxTeamOnLeavePct)
      return false;
  }
  if (w.minNoticeDays !== undefined && ctx.noticeDays < w.minNoticeDays)
    return false;
  return true;
}

export interface StoredRule {
  id: string;
  name: string;
  priority: number;
  active: boolean | null;
  rule: unknown;
  created_at?: string;
}

/** First active, valid rule (by priority, then age) whose conditions match, or null. */
export function evaluateRules<T extends StoredRule>(
  rules: readonly T[],
  ctx: RuleContext,
): (T & { parsed: PolicyRule }) | null {
  const ordered = [...rules].sort(
    (a, b) =>
      a.priority - b.priority ||
      (a.created_at ?? "").localeCompare(b.created_at ?? ""),
  );
  for (const r of ordered) {
    if (r.active === false) continue;
    const parsed = PolicyRuleSchema.safeParse(r.rule);
    if (parsed.success && ruleMatches(parsed.data, ctx))
      return { ...r, parsed: parsed.data };
  }
  return null;
}

/** Readable validation messages for the policy editor. */
export function describeRuleErrors(input: unknown): string[] {
  const r = PolicyRuleSchema.safeParse(input);
  if (r.success) return [];
  return r.error.issues.map((i) => {
    const path = i.path.join(".") || "rule";
    if (i.code === "unrecognized_keys")
      return `${path}: unknown setting ${i.keys.map((k) => `"${k}"`).join(", ")}`;
    return `${path}: ${i.message}`;
  });
}
