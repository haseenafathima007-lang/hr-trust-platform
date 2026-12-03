import type { NotificationMessage, Notifier } from "./provider";

const outbox: (NotificationMessage & { providerRef: string })[] = [];

export function getOutbox() {
  return outbox.map((message) => ({ ...message }));
}

export const consoleNotifier: Notifier = {
  async send(message) {
    const providerRef = `console-${outbox.length + 1}`;
    outbox.push({ ...message, providerRef });
    // Message content and links may contain personal data or action tokens.
    console.log("Notification stored in development outbox", providerRef);
    return { providerRef };
  },
};
