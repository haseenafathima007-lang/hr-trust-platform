import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/db/admin";
import type { Notifier } from "./provider";
/**
 * Development outbox. `recipientId` limits it to one person's own messages (everyone except HR and
 * admins): live action links are bearer credentials, so nobody may read another person's links.
 */
export async function getOutbox(orgId: string, recipientId?: string) {
  let query = createAdminClient()
    .from("notifications")
    .select("*")
    .eq("org_id", z.uuid().parse(orgId));
  if (recipientId !== undefined)
    query = query.eq("recipient_employee_id", z.uuid().parse(recipientId));
  const { data, error } = await query
    .order("sent_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("Outbox read failed");
  const ids = [...new Set(data.map((m) => m.recipient_employee_id))];
  const names = ids.length
    ? await createAdminClient()
        .from("employees")
        .select("id,full_name")
        .in("id", ids)
    : { data: [] as { id: string; full_name: string }[] };
  return data.map((m) => ({
    ...m,
    recipient_name:
      (names.data ?? []).find((n) => n.id === m.recipient_employee_id)
        ?.full_name ?? null,
  }));
}
function redactActionLinks(text: string) {
  return text.replace(/(\/a\/)[A-Za-z0-9_-]+/g, "$1[redacted]");
}

/**
 * Outside production the outbox keeps action links so /dev/outbox can open them (demo and E2E).
 * In production the console provider still redacts them: tokens must never be stored.
 */
export const keepsActionLinks = () => process.env.NODE_ENV !== "production";

export const consoleNotifier: Notifier = {
  async send(message) {
    const providerRef = randomUUID();
    const keep = keepsActionLinks();
    const { error } = await createAdminClient()
      .from("notifications")
      .insert({
        org_id: message.orgId,
        recipient_employee_id: message.recipientEmployeeId,
        channel: message.channel,
        subject: keep ? message.subject : redactActionLinks(message.subject),
        body: keep ? message.body : redactActionLinks(message.body),
        link_url:
          !keep && message.linkUrl?.includes("/a/") ? null : message.linkUrl,
        sent_at: new Date().toISOString(),
        provider_ref: providerRef,
      });
    if (error) throw new Error("Notification write failed");
    console.log("Notification stored in development outbox", providerRef);
    return { providerRef };
  },
};
