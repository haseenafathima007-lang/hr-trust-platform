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

test("keeps action links outside production and redacts them in production", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const message = {
    orgId: "org",
    recipientEmployeeId: "employee",
    subject: "Check your details",
    body: "Tap http://localhost:3000/a/abcDEF123_-",
    linkUrl: "http://localhost:3000/a/abcDEF123_-",
    channel: "console" as const,
  };
  try {
    vi.stubEnv("NODE_ENV", "development");
    await consoleNotifier.send(message);
    expect(insert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: message.body,
        link_url: message.linkUrl,
      }),
    );
    vi.stubEnv("NODE_ENV", "production");
    await consoleNotifier.send(message);
    expect(insert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: "Tap http://localhost:3000/a/[redacted]",
        link_url: null,
      }),
    );
  } finally {
    vi.unstubAllEnvs();
    log.mockRestore();
  }
});
