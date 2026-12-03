import { env } from "@/lib/env";
import { consoleNotifier } from "./console";
import { smtpNotifier } from "./smtp";
import { whatsappNotifier } from "./whatsapp";

const notifiers = {
  console: consoleNotifier,
  smtp: smtpNotifier,
  whatsapp: whatsappNotifier,
};

export function getNotifier() {
  return notifiers[env.NOTIFY_PROVIDER];
}
