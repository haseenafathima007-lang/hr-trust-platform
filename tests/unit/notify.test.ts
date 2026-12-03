import { test, expect, vi } from "vitest";
const { insert } = vi.hoisted(() => ({
  insert: vi.fn().mockResolvedValue({ error: null }),
}));
vi.mock("@/lib/db/admin", () => ({
  createAdminClient: () => ({ from: () => ({ insert }) }),
}));
import { consoleNotifier } from "@/lib/notify/console";
test("writes notification content and logs only a reference", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const { providerRef } = await consoleNotifier.send({
      orgId: "org",
      recipientEmployeeId: "employee",
      subject: "Fixture",
      body: "Demo",
      channel: "console",
    });
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Fixture",
        body: "Demo",
        provider_ref: providerRef,
      }),
    );
    expect(log).toHaveBeenCalledWith(
      "Notification stored in development outbox",
      providerRef,
    );
  } finally {
    log.mockRestore();
  }
});
