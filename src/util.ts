/**
 * Small helpers every factory module shares: the error clients see, error text, record check, the end of a command's
 * output, usage sums, and reading the factory's own files; the file helpers are memory-store's. Imports only `node:` and memory-store, so every
 * module may import it.
 */
import { readFile } from "node:fs/promises";
import { ifMissing, jsonLines } from "memory-store";

export { ifMissing, isBusy, jsonLines, writeAtomic } from "memory-store";

/** How much of a failed command's output an error message keeps. */
export const ERROR_TAIL_CHARS = 1000;

export type FactoryErrorCode = "invalid" | "not_found" | "busy" | "refused" | "failed";

/** `{force: true}`: a refused `tasks.remove` that `force: true` would carry out. */
export type FactoryErrorDetail = { force: true };

/** One sentence with a code (`core.ts` names them). */
export class FactoryError extends Error {
  readonly code: FactoryErrorCode;
  readonly detail: FactoryErrorDetail | undefined;
  constructor(code: FactoryErrorCode, message: string, detail?: FactoryErrorDetail) {
    super(message);
    this.name = "FactoryError";
    this.code = code;
    this.detail = detail;
  }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The trimmed end of a command's output, `"killed"` when it printed nothing. */
export function outputTail(output: string, chars: number = ERROR_TAIL_CHARS): string {
  return output.trim().slice(-chars) || "killed";
}

/** Cost in cents. */
export function cents(cost: number): number {
  return Math.round(cost * 100) / 100;
}

/** An id as the views show it: its first 8 characters. */
export function short(id: string | null | undefined): string {
  return (id ?? "").slice(0, 8);
}

/** `115k`. */
export function kiloTokens(tokens: number): string {
  return `${Math.round(tokens / 1000)}k`;
}

/** `$2.10`. */
export function dollars(cost: number): string {
  return `$${cost.toFixed(2)}`;
}

/** `jsonLines` of the file `path`; none when it does not exist. */
export async function readJsonl<T = Record<string, unknown>>(path: string): Promise<T[]> {
  return jsonLines<T>(await ifMissing(readFile(path, "utf8"), ""));
}

/** Tokens and cost (dollars) of model calls; `input` is uncached input tokens. */
export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number };
export const NO_USAGE: Usage = Object.freeze({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });

/** `a` plus `b`, null when both are. */
export function addUsage(a: Usage, b: Usage | null): Usage;
export function addUsage(a: Usage | null, b: Usage | null): Usage | null;
export function addUsage(a: Usage | null, b: Usage | null): Usage | null {
  if (b === null) return a;
  if (a === null) return { ...b };
  return { input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, cost: a.cost + b.cost };
}

/** Cache reads over all input tokens (input + cacheRead + cacheWrite), 0..1; null without input tokens. */
export function cacheHitRate(usage: Usage | null): number | null {
  if (usage === null) return null;
  const inputTokens = usage.input + usage.cacheRead + usage.cacheWrite;
  return inputTokens === 0 ? null : usage.cacheRead / inputTokens;
}

/** Pi's `usage` of one assistant message, a field it left out counted 0; null without one. */
export function piUsage(raw: unknown): Usage | null {
  if (!isRecord(raw)) return null;
  const n = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  return { input: n(raw.input), output: n(raw.output), cacheRead: n(raw.cacheRead), cacheWrite: n(raw.cacheWrite), cost: n(isRecord(raw.cost) ? raw.cost.total : 0) };
}
