import { EngineError, type CloseReason } from "@/engine/types";

export const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);
export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${money(Math.abs(n))}`;
export const tone = (n: number) => (n > 0 ? "text-emerald-600 dark:text-emerald-400" : n < 0 ? "text-red-600 dark:text-red-400" : "");
export const errorText = (e: unknown) => (e instanceof EngineError ? e.message : "That did not work. Try again.");
export const time = (ms: number) => new Date(ms).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const REASONS: Partial<Record<CloseReason, string>> = { manual: "Closed by you", stop_loss: "Stop loss", take_profit: "Take profit", daily_loss_limit: "Daily loss limit", maximum_loss_limit: "Maximum loss limit", stop_out: "Margin stop out", partial_take_profit: "Partial take profit" };
export const reasonText = (r: CloseReason) => REASONS[r] ?? "Closed";
