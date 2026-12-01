import { redact } from "./phi";

/**
 * The only logger the app should use. It redacts PHI fields and never logs
 * free-text bodies. Do not use console.log with patient objects anywhere else.
 */
export const log = {
  info(event: string, meta?: Record<string, unknown>) {
    console.info(`[copilot] ${event}`, meta ? JSON.stringify(redact(meta)) : "");
  },
  warn(event: string, meta?: Record<string, unknown>) {
    console.warn(`[copilot] ${event}`, meta ? JSON.stringify(redact(meta)) : "");
  },
  /** Errors: log the class/status only — SDK error messages can echo request content. */
  error(event: string, err: unknown) {
    const e = err as { name?: string; status?: number };
    console.error(`[copilot] ${event}`, e?.name ?? "Error", e?.status ?? "");
  },
};
