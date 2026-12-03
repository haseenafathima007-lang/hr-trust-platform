import { NotImplementedError, type Notifier } from "./provider";

export const smtpNotifier: Notifier = {
  async send() {
    throw new NotImplementedError(
      "The smtp notification provider is not implemented.",
    );
  },
};
