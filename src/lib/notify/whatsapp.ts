import { NotImplementedError, type Notifier } from "./provider";

export const whatsappNotifier: Notifier = {
  async send() {
    throw new NotImplementedError(
      "The whatsapp notification provider is not implemented.",
    );
  },
};
