import type { z } from "zod";
export type ActionResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string>; retryable?: boolean };
/** retryable = the request itself was fine but could not be processed now (signed out, server hiccup); safe to try again later. */
export const fail = (error: string, retryable = false): { ok: false; error: string; retryable: boolean } => ({ ok: false, error, retryable });
export const invalid = (e: z.ZodError): { ok: false; error: string; fieldErrors: Record<string, string> } => ({
  ok: false, error: e.issues[0]?.path.length ? "Check the highlighted fields." : e.issues[0]?.message ?? "Check your entries.",
  fieldErrors: Object.fromEntries(e.issues.map((i) => [i.path.join("."), i.message])) });
