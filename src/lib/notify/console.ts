import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/db/admin";
import type { Notifier } from "./provider";
export async function getOutbox(orgId: string) {
  const { data, error } = await createAdminClient()
    .from("notifications")
    .select("*")
    .eq("org_id", z.uuid().parse(orgId))
    .order("sent_at");
  if (error) throw new Error("Outbox read failed");
  return data;
}
function redactActionLinks(text: string) {
  return text.replace(/(\/a\/)[A-Za-z0-9_-]+/g, "$1[redacted]");
}

export const consoleNotifier: Notifier = {
  async send(message) {
    const providerRef = randomUUID();
    const { error } = await createAdminClient()
      .from("notifications")
      .insert({
        org_id: message.orgId,
        recipient_employee_id: message.recipientEmployeeId,
        channel: message.channel,
        subject: redactActionLinks(message.subject),
        body: redactActionLinks(message.body),
        link_url: message.linkUrl?.includes("/a/") ? null : message.linkUrl,
        sent_at: new Date().toISOString(),
        provider_ref: providerRef,
      });
    if (error) throw new Error("Notification write failed");
    console.log("Notification stored in development outbox", providerRef);
    return { providerRef };
  },
};
