import "server-only";
import { createAdminClient } from "@/lib/db/admin";
import type { Database } from "@/lib/db/types";
import { getNotifier } from "./index";
import type { NotificationMessage } from "./provider";

type Role = Database["public"]["Enums"]["app_role"];
type Channel = NotificationMessage["channel"];

/** The employee's preferred channel from their login profile (email when they have no login). */
export async function preferredChannels(
  orgId: string,
  employeeIds: string[],
): Promise<Map<string, Channel>> {
  const out = new Map<string, Channel>();
  if (employeeIds.length === 0) return out;
  const { data, error } = await createAdminClient()
    .from("profiles")
    .select("employee_id,preferred_channel")
    .eq("org_id", orgId)
    .in("employee_id", employeeIds);
  if (error) throw new Error("Profile lookup failed");
  for (const p of data ?? [])
    if (p.employee_id) out.set(p.employee_id, p.preferred_channel);
  return out;
}

/** Sends one message to an employee on their preferred channel. Message text must not contain sensitive values. */
export async function notifyEmployee(
  orgId: string,
  employeeId: string,
  message: Omit<
    NotificationMessage,
    "orgId" | "recipientEmployeeId" | "channel"
  >,
) {
  const channel =
    (await preferredChannels(orgId, [employeeId])).get(employeeId) ?? "email";
  return getNotifier().send({
    ...message,
    orgId,
    recipientEmployeeId: employeeId,
    channel,
  });
}

/** Notifies every active login with one of the roles (e.g. HR when a change request arrives). */
export async function notifyRoles(
  orgId: string,
  roles: Role[],
  message: Omit<
    NotificationMessage,
    "orgId" | "recipientEmployeeId" | "channel"
  >,
) {
  const { data, error } = await createAdminClient()
    .from("profiles")
    .select("employee_id,preferred_channel")
    .eq("org_id", orgId)
    .eq("disabled", false)
    .in("role", roles);
  if (error) throw new Error("Recipient lookup failed");
  let sent = 0;
  for (const p of data ?? []) {
    if (!p.employee_id) continue;
    await getNotifier().send({
      ...message,
      orgId,
      recipientEmployeeId: p.employee_id,
      channel: p.preferred_channel,
    });
    sent++;
  }
  return { sent };
}
