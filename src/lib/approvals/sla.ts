/** APR-5 SLA. Thresholds are divided by APPROVAL_SLA_SCALE for demos (1440 → 1 and 2 minutes). */
export const REMIND_AFTER_HOURS = 24;
export const ESCALATE_AFTER_HOURS = 48;

export type SlaAction = "none" | "remind" | "escalate";

export function slaThresholdsMs(scale = 1) {
  const s = scale > 0 ? scale : 1;
  return {
    remindMs: (REMIND_AFTER_HOURS * 3_600_000) / s,
    escalateMs: (ESCALATE_AFTER_HOURS * 3_600_000) / s,
  };
}

/** Assignment time resets on escalation, and so does the reminder. */
export function slaStatus(
  now: Date,
  request: {
    assignedAt: string | Date | null;
    reminderSentAt: string | Date | null;
  },
  scale = 1,
): SlaAction {
  if (!request.assignedAt) return "none";
  const elapsed = now.getTime() - new Date(request.assignedAt).getTime();
  const { remindMs, escalateMs } = slaThresholdsMs(scale);
  if (elapsed >= escalateMs) return "escalate";
  if (elapsed >= remindMs && !request.reminderSentAt) return "remind";
  return "none";
}
