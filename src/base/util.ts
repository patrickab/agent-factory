/**
 * Small helpers every factory module shares: the error clients see, error text, record check, the end of a command's
 * output, usage sums, units and text forms (cents, durations, titles), the id lookup (`byId`), absolute paths
 * scrubbed from text (`withoutPaths`), reading the factory's own files, and `checked`, the one formatter of a schema
 * check's errors; the file helpers are memory-store's. Imports only `node:`, memory-store and pi-schema, so every
 * module may import it.
 */
import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { Validator } from "@earendil-works/pi-schema";
import { ifMissing, jsonLines } from "memory-store";
import type { Usage } from "../answers.ts";

export { ifMissing, isBusy, jsonLines, writeAtomic } from "memory-store";

/** What changes when a file is written: size and mtime; null when it is gone. */
export function fileStamp(path: string): string | null {
  const stat = statSync(path, { throwIfNoEntry: false });
  return stat === undefined ? null : `${stat.size}:${stat.mtimeMs}`;
}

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

/**
 * `value` when `validator` accepts it, else `invalid`: `<name>: <field> <why>; ...`, the field a dotted JSON Pointer
 * (`/tasks/0/key` reads `tasks.0.key`), the root `params`.
 */
export function checked<T>(validator: Validator<T>, value: unknown, name: string): T {
  if (validator.check(value)) return value;
  const problems = validator.errors(value).map((error) => `${error.path === "" ? "params" : error.path.slice(1).replaceAll("/", ".")} ${error.message}`);
  throw new FactoryError("invalid", `${name}: ${problems.join("; ")}`);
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

/** A cost in dollars as whole cents, the unit of `FactoryCard.cost`; undefined while unknown. */
export function toCents(dollars: number | null | undefined): number | undefined {
  return dollars === null || dollars === undefined ? undefined : Math.round(dollars * 100);
}

/** Milliseconds as whole minutes, rounded: `41m`, `1h06m`. */
export function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m`;
}

/** One line: each newline with the whitespace around it becomes one space (git output in an error). */
export function oneLine(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").trim();
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** `type(scope)!: text` of a conventional title; the prefix without its colon. */
const CONVENTIONAL_TITLE = /^([a-z]+(?:\([^()]*\))?!?):\s*(.*)$/is;

/** A title split at its conventional prefix; no prefix leaves `prefix` empty. */
export function splitTitle(title: string): { prefix: string; text: string } {
  const match = CONVENTIONAL_TITLE.exec(title);
  return match === null ? { prefix: "", text: title } : { prefix: match[1]!, text: match[2]! };
}

/** An id as the views show it: its first 8 characters. */
export function short(id: string | null | undefined): string {
  return (id ?? "").slice(0, 8);
}

/** `115k`. */
export function kiloTokens(tokens: number): string {
  return `${Math.round(tokens / 1000)}k`;
}

/** `$2.10`; `?` for an unknown cost. */
export function dollars(cost: number | null): string {
  return cost === null ? "?" : `$${cost.toFixed(2)}`;
}

/** `jsonLines` of the file `path`; none when it does not exist. */
export async function readJsonl<T = Record<string, unknown>>(path: string): Promise<T[]> {
  return jsonLines<T>(await ifMissing(readFile(path, "utf8"), ""));
}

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

/** The item whose id is `id` or starts with it; an empty id is `invalid`, none `not_found`, several `invalid`. */
export function byId<T>(items: readonly T[], idOf: (item: T) => string, id: unknown, noun: string): T {
  const wanted = nonEmpty(id)?.trim();
  if (wanted === undefined) throw new FactoryError("invalid", `the id of a ${noun} must not be empty`);
  const exact = items.find((item) => idOf(item) === wanted);
  if (exact !== undefined) return exact;
  const matches = items.filter((item) => idOf(item).startsWith(wanted));
  if (matches.length === 0) throw new FactoryError("not_found", `no ${noun} has an id starting with "${wanted}"`);
  if (matches.length > 1) throw new FactoryError("invalid", `"${wanted}" matches ${matches.length} ${noun}s (${matches.map(idOf).join(", ")}), give more of the id`);
  return matches[0];
}

export function nonEmpty(value: unknown): string | undefined {
  return typeof value !== "string" || value.trim() === "" ? undefined : value;
}

/** Every absolute path in free text as `<path>` (one rule for the agent view and a wave's stage details). */
export function withoutPaths(text: string): string {
  return text.replace(/(^|[\s'"`(=])\/[^\s'"`),;/]+\/[^\s'"`),;]*/g, "$1<path>");
}
