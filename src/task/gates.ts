/**
 * The one gate runner (contract gate-runner): `runGates` runs a list of gate commands on a tree, in order, up to the
 * first failing one. Round gates, merge gates, a wave's suite and the gate proof all call it.
 * - A failed step runs once more; failing, then passing, it counts as passed and `flaky`. No rerun after exit
 *   `INFRA_EXIT`, a kill or a timeout, nor for a step whose trailer (`rerunsTrailer`, last output line) says it reran itself
 * - Each run holds a slot: the gates queue for a step of `gatesQueue`, else the test queue (`test-slots.ts`)
 * - With `base`, the trailer's failing files of a failed rerunnable step run once more in a detached worktree of the
 *   task's base (`after_create`, `FACTORY_BASE`, `FACTORY_TESTS`, removed after): `baseRed`
 * - Throws only for an empty root or its own git failure; a failing command is a verdict
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAfterCreate } from "../base/config.ts";
import { dropPackageSnapshots, git, removeUntracked, taskBase } from "../base/git.ts";
import type { CommandResult, Exec } from "../base/run.ts";
import { INFRA_EXIT, OUTPUT_TAIL_CHARS, passed, type Task } from "./state.ts";
import { slotPool, withSlot } from "../pool/test-slots.ts";

export type GateVerdict = "passed" | "flaky" | "failed" | "infra" | "base_red";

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
  /** The failing step's trailer-named files that fail on the base too. */
  baseRed: string[];
}

export interface GateTree {
  /** The worktree the steps run in. */
  root: string;
  exec: Exec;
  /** Runs the git commands of the base rerun and the clean-up, which a cancel must not cut short. */
  cleanup: Exec;
  /** Added to every step's env. */
  env?: Record<string, string>;
  /** Steps equal to one of these take the gates queue, every other step a test slot. */
  gatesQueue: readonly string[][];
  /** Present: a failed rerunnable step's trailer-named failing files run once more on the task's base. */
  base?: { task: Pick<Task, "mainBranch" | "baseSha">; afterCreate: readonly string[][] };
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
      const { result, flaky } = await runStep(argv, tree, tree.root, tree.env ?? {});
      const step = gateStep(argv, result, flaky);
      steps.push(step);
      if (passed(result)) continue;
      const baseRed = tree.base !== undefined && rerunnable(result) ? await failingOnBase(tree, tree.base, argv, result.output) : [];
      return { steps, verdict: failedVerdict(result, baseRed), failing: { ...step, output: result.output }, baseRed };
    }
  } finally {
    if (tree.clean) await removeUntracked(tree.cleanup, tree.root);
  }
  const isFlaky = steps.some((step) => step.flaky !== undefined);
  return { steps, verdict: isFlaky ? "flaky" : "passed", failing: null, baseRed: [] };
}

/** A command's result as a gate step (`flaky` null: it did not pass on a rerun). */
export function gateStep(argv: string[], result: CommandResult, flaky: string[] | null = null): GateStep {
  const step: GateStep = { argv, exitCode: result.exitCode, killed: result.killed, durationMs: result.durationMs, outputTail: result.output.slice(-OUTPUT_TAIL_CHARS) };
  if (flaky !== null) step.flaky = flaky;
  return step;
}

/** `infra` for exit `INFRA_EXIT` without a kill, `base_red` when every trailer-named failing file is red on the base too. */
function failedVerdict(result: CommandResult, baseRed: readonly string[]): GateVerdict {
  if (result.exitCode === INFRA_EXIT && !result.killed) return "infra";
  const isAllRedOnBase = baseRed.length > 0 && baseRed.length === innerReruns(result.output).failing.length;
  return isAllRedOnBase ? "base_red" : "failed";
}

/** One step in `cwd`, once more when it failed and may (`rerunnable`), did not rerun inside and `stop` allows. */
async function runStep(argv: string[], tree: GateTree, cwd: string, env: Record<string, string>): Promise<{ result: CommandResult; flaky: string[] | null }> {
  const isGatesQueue = tree.gatesQueue.some((gate) => JSON.stringify(gate) === JSON.stringify(argv));
  const pool = isGatesQueue ? slotPool("gates") : slotPool();
  const slotted = () => withSlot(pool, tree.stop, (slotEnv) => tree.exec(argv, { cwd, env: { ...slotEnv, ...env } }));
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

/** The failed step's trailer-named failing files that fail again in a detached worktree of the task's base. */
async function failingOnBase(tree: GateTree, base: NonNullable<GateTree["base"]>, argv: string[], output: string): Promise<string[]> {
  const { failing } = innerReruns(output);
  if (failing.length === 0) return [];
  const baseCommit = await taskBase(tree.cleanup, tree.root, base.task);
  const path = await mkdtemp(join(tmpdir(), "factory-base-"));
  try {
    await git(tree.cleanup, tree.root, ["worktree", "add", "--quiet", "--detach", path, baseCommit]);
    await runAfterCreate(tree.exec, path, [...base.afterCreate]);
    const env = { ...tree.env, FACTORY_BASE: baseCommit, FACTORY_TESTS: failing.join(" ") };
    const { result } = await runStep(argv, tree, path, env);
    const failingThere = innerReruns(result.output).failing;
    return failing.filter((file) => failingThere.includes(file));
  } finally {
    await dropPackageSnapshots(tree.cleanup, path);
    await tree.cleanup(["git", "worktree", "remove", "--force", "--force", path], { cwd: tree.root });
    await rm(path, { recursive: true, force: true });
  }
}
