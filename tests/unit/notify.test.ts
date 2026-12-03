import { consoleNotifier, getOutbox } from "@/lib/notify/console";
import { expect, test, vi } from "vitest";

test("stores the notification and logs its reference", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const message = {
    orgId: "demo-org",
    recipientEmployeeId: "demo-employee",
    channel: "console" as const,
    subject: "Demo",
    body: "Hello",
  };
  try {
    const { providerRef } = await consoleNotifier.send(message);
    expect(getOutbox().at(-1)).toEqual({ ...message, providerRef });
    expect(log).toHaveBeenCalledWith(
      "Notification stored in development outbox",
      providerRef,
    );
  } finally {
    log.mockRestore();
  }
});
