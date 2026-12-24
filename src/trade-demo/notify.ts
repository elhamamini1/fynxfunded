import { toast as base, type ExternalToast } from "sonner";

/** Messages of the terminal. On phones they show at the top, so they never cover the menu at the bottom. */
const opts = (): ExternalToast => (typeof window !== "undefined" && window.matchMedia?.("(max-width: 1023px)").matches ? { position: "top-center" } : {});
export const toast = Object.assign((text: string, more?: ExternalToast) => base(text, { ...opts(), ...more }), { success: (text: string) => base.success(text, opts()), error: (text: string) => base.error(text, opts()) });
