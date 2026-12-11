/**
 * The one gate runner (contract gate-runner): `runGates` runs a list of gate commands on a tree, in order, up to the
 * first failing one. Round gates, merge gates, a wave's suite and the gate proof all call it.
 * - A failed step runs once more; failing, then passing, it counts as passed and `flaky`. No rerun after exit
 *   `INFRA_EXIT`, a kill or a timeout, nor for a step whose trailer (`rerunsTrailer`, last output line) says it reran itself
 * - Each run holds a slot: the gates queue for a step of `gatesQueue`, else the test queue (`test-slots.ts`)
 * - Throws only for an empty root or its own git failure; a failing command is a verdict
 */
import { removeUntracked } from "../base/git.ts";
import type { CommandResult, Exec } from "../base/run.ts";
import { INFRA_EXIT, OUTPUT_TAIL_CHARS, passed } from "./state.ts";
import { slotPool, withSlot } from "../pool/test-slots.ts";

export type GateVerdict = "passed" | "flaky" | "failed" | "infra";

export interface GateStep {
  argv: string[];
  /** Null when a signal ended the command, so a killed gate never reads as exit 0. */
  exitCode: number | null;
  killed: boolean;
  /** The time of both runs of a rerun step. */
  durationMs: number;
  outputTail: string;
  /** A step that passed on its rerun (or whose trailer names flaky tests): its failing test names, else its command. Absent otherwise. */
  flaky?: string[];
}

export interface GateRun {
  steps: GateStep[];
  verdict: GateVerdict;
  /** The failing step with the whole output of its last run; never stored, callers write it to their logs. */
  failing: (GateStep & { output: string }) | null;
}

export interface GateTree {
  /** The worktree the steps run in. */
  root: string;
  exec: Exec;
  /** Runs the clean-up, which a cancel must not cut short. */
  cleanup: Exec;
  /** Added to every step's env. */
  env?: Record<string, string>;
  /** Steps equal to one of these take the gates queue, every other step a test slot. */
  gatesQueue: readonly string[][];
  /** The worktree was clean before: untracked files after the steps are their output and are removed. */
  clean?: boolean;
  stop: () => boolean;
}

/** The trailer `gate-reruns: {"flaky": [...], "reran": [...]}`: names the step reran itself, passing then (`flaky`) or failing again (`reran`). */
export const RERUNS_MARK = "gate-reruns: ";

/** The trailer line of a step that reran `flaky` (passed then) and `reran` (failed again) itself; null when it reran nothing. */
export function rerunsTrailer(flaky: readonly string[], reran: readonly string[]): string | null {
  return flaky.length === 0 && reran.length === 0 ? null : `${RERUNS_MARK}${JSON.stringify({ flaky, reran })}`;
}

/**
 * What the output's last line, its trailer (`rerunsTrailer`), says the step reran: `flaky` (passed then), `failing`
 * (failed again), `reran` whether it reran anything.
 */
export function innerReruns(output: string): { flaky: string[]; failing: string[]; reran: boolean } {
  const last = output.trimEnd().split("\n").at(-1)?.trim() ?? "";
  if (!last.startsWith(RERUNS_MARK)) return { flaky: [], failing: [], reran: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(last.slice(RERUNS_MARK.length));
  } catch {
    return { flaky: [], failing: [], reran: false };
  }
  const names = (value: unknown) => (Array.isArray(value) ? value.filter((name): name is string => typeof name === "string" && name.trim() !== "").map((name) => name.trim()) : []);
  const record = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  const flaky = [...new Set(names(record.flaky))].slice(0, MAX_NAMES);
  const failing = [...new Set(names(record.reran))].slice(0, MAX_NAMES);
  return { flaky, failing, reran: flaky.length > 0 || failing.length > 0 };
}

/** At most this many names are recorded for one step. */
const MAX_NAMES = 20;

/** Lines that name a failing test: bun, jest, vitest, mocha-like marks, go, pytest. */
const FAILING_TEST = [/^\(fail\)\s+(.+?)(?:\s+\[[\d.]+\s*m?s\])?$/, /^[✗✕×]\s+(.+?)(?:\s+\(\d+(?:\.\d+)?\s*m?s\))?$/, /^--- FAIL:\s+(\S+)/, /^FAILED\s+(\S+)/];

/** The failing test names in a run's output, at most `MAX_NAMES`, in order and without repeats. */
export function failingTests(output: string): string[] {
  const names: string[] = [];
  for (const line of output.split("\n")) {
    const text = line.trim();
    for (const pattern of FAILING_TEST) {
      const name = pattern.exec(text)?.[1]?.trim();
      if (name && !names.includes(name)) names.push(name);
    }
    if (names.length >= MAX_NAMES) break;
  }
  return names.slice(0, MAX_NAMES);
}

/** Whether a failed run may run again: not after exit `INFRA_EXIT`, a kill or a timeout. */
function rerunnable(result: CommandResult): boolean {
  return !passed(result) && !result.killed && !result.timedOut && result.exitCode !== null && result.exitCode !== INFRA_EXIT;
}

/** Runs the gates of `list` on `tree` up to the first failing one. */
export async function runGates(list: readonly string[][], tree: GateTree): Promise<GateRun> {
  if (tree.root === "") throw new Error("runGates: the tree's root is empty");
  const steps: GateStep[] = [];
  try {
    for (const argv of list) {
      const { result, flaky } = await runStep(argv, tree);
      const step = gateStep(argv, result, flaky);
      steps.push(step);
      if (passed(result)) continue;
      return { steps, verdict: failedVerdict(result), failing: { ...step, output: result.output } };
    }
  } finally {
    if (tree.clean) await removeUntracked(tree.cleanup, tree.root);
  }
  const isFlaky = steps.some((step) => step.flaky !== undefined);
  return { steps, verdict: isFlaky ? "flaky" : "passed", failing: null };
}

/** A command's result as a gate step (`flaky` null: it did not pass on a rerun). */
export function gateStep(argv: string[], result: CommandResult, flaky: string[] | null = null): GateStep {
  const step: GateStep = { argv, exitCode: result.exitCode, killed: result.killed, durationMs: result.durationMs, outputTail: result.output.slice(-OUTPUT_TAIL_CHARS) };
  if (flaky !== null) step.flaky = flaky;
  return step;
}

/** `infra` for exit `INFRA_EXIT` without a kill, else `failed`. */
function failedVerdict(result: CommandResult): GateVerdict {
  return result.exitCode === INFRA_EXIT && !result.killed ? "infra" : "failed";
}

/** One step, once more when it failed and may (`rerunnable`), did not rerun inside and `stop` allows. */
async function runStep(argv: string[], tree: GateTree): Promise<{ result: CommandResult; flaky: string[] | null }> {
  const isGatesQueue = tree.gatesQueue.some((gate) => JSON.stringify(gate) === JSON.stringify(argv));
  const pool = isGatesQueue ? slotPool("gates") : slotPool();
  const slotted = () => withSlot(pool, tree.stop, (slotEnv) => tree.exec(argv, { cwd: tree.root, env: { ...slotEnv, ...tree.env } }));
  const first = await slotted();
  const inner = innerReruns(first.output);
  if (passed(first)) return { result: first, flaky: inner.flaky.length > 0 ? inner.flaky : null };
  if (inner.reran || !rerunnable(first) || tree.stop()) return { result: first, flaky: null };
  const second = await slotted();
  const result = { ...second, durationMs: first.durationMs + second.durationMs };
  if (!passed(second)) return { result, flaky: null };
  const names = [...new Set([...failingTests(first.output), ...innerReruns(second.output).flaky])].slice(0, MAX_NAMES);
  return { result, flaky: names.length > 0 ? names : [argv.join(" ")] };
}
