export interface NotificationMessage {
  orgId: string;
  recipientEmployeeId: string;
  channel: "email" | "whatsapp" | "sms" | "console";
  subject: string;
  body: string;
  linkUrl?: string;
}

export interface Notifier {
  send(msg: NotificationMessage): Promise<{ providerRef: string }>;
}

export class NotImplementedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotImplementedError";
  }
}
