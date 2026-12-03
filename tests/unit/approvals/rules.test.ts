import { describe, expect, test } from "vitest";
import {
  DEFAULT_RULE,
  PolicyRuleSchema,
  describeRuleErrors,
  evaluateRules,
  ruleMatches,
  type RuleContext,
} from "@/lib/approvals/rules";

const base: RuleContext = {
  leaveTypeCode: "CL",
  days: 1,
  balance: 12,
  teamSize: 10,
  teamOnLeaveThatDay: 0,
  noticeDays: 3,
};
const stored = (
  id: string,
  priority: number,
  rule: unknown,
  active = true,
) => ({ id, name: id, priority, rule, active });

describe("default rule (APR-2)", () => {
  test.each<[string, Partial<RuleContext>, boolean]>([
    ["1 day CL with balance, nobody away", {}, true],
    ["half day", { days: 0.5 }, true],
    ["2 days", { days: 2 }, false],
    ["sick leave", { leaveTypeCode: "SL" }, false],
    ["no balance row", { balance: null }, false],
    ["balance below days", { balance: 0.5 }, false],
    ["2 of 10 away (20%)", { teamOnLeaveThatDay: 2 }, true],
    [
      "3 of 10 away (30%, not fewer than 30%)",
      { teamOnLeaveThatDay: 3 },
      false,
    ],
    ["1 of 3 away (33%)", { teamSize: 3, teamOnLeaveThatDay: 1 }, false],
    ["team of one", { teamSize: 1, teamOnLeaveThatDay: 0 }, true],
  ])("%s", (_l, over, expected) =>
    expect(ruleMatches(DEFAULT_RULE, { ...base, ...over })).toBe(expected),
  );
});

describe("evaluateRules", () => {
  test("first matching rule by priority wins; inactive and invalid rules are skipped", () => {
    const rules = [
      stored("route-long", 2, {
        action: "route_to_hr",
        when: { maxDays: 100 },
      }),
      stored("bad", 0, { action: "approve_everything", when: {} }),
      stored("inactive", 0, { action: "auto_approve", when: {} }, false),
      stored("default", 1, DEFAULT_RULE),
    ];
    expect(evaluateRules(rules, base)?.id).toBe("default");
    expect(evaluateRules(rules, { ...base, days: 5 })?.id).toBe("route-long");
    expect(evaluateRules(rules, { ...base, days: 500 })).toBeNull();
  });

  test("notice period", () => {
    const rules = [
      stored("notice", 1, {
        action: "auto_approve",
        when: { minNoticeDays: 7 },
      }),
    ];
    expect(evaluateRules(rules, { ...base, noticeDays: 7 })?.id).toBe("notice");
    expect(evaluateRules(rules, { ...base, noticeDays: 6 })).toBeNull();
  });

  test("an empty when matches everything", () => {
    expect(
      evaluateRules(
        [stored("all", 1, { action: "route_to_hr", when: {} })],
        base,
      )?.parsed.action,
    ).toBe("route_to_hr");
  });
});

describe("schema", () => {
  test("accepts the default rule and rejects unknown actions, keys and values with readable errors", () => {
    expect(PolicyRuleSchema.safeParse(DEFAULT_RULE).success).toBe(true);
    expect(
      describeRuleErrors({ action: "auto_approve", when: { maxDayz: 1 } }),
    ).toEqual(['when: unknown setting "maxDayz"']);
    expect(describeRuleErrors({ action: "yes", when: {} })[0]).toMatch(
      /^action:/,
    );
    expect(
      describeRuleErrors({
        action: "auto_approve",
        when: { maxTeamOnLeavePct: 150 },
      })[0],
    ).toMatch(/^when.maxTeamOnLeavePct:/);
    expect(
      describeRuleErrors({
        action: "auto_approve",
        when: { leaveTypes: ["XX"] },
      })[0],
    ).toMatch(/^when.leaveTypes.0:/);
  });
});
