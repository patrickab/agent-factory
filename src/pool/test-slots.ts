/**
 * Queues shared machine-wide by every repository this factory serves, so runs share the machine instead of each taking all of it.
 * Each queue (`SlotName`) is a slot pool (`pool.ts`) under `<factory home>/<name>-slots`, sized by `slotCounts`:
 * - test: every merge gate command (except `gates` commands inside `mergeWorktree`, which hold a gates slot) and `factory slot -- <cmd>` holds one; the command gets `FACTORY_TEST_JOBS` =
 *   cores / size and `FACTORY_SLOT_HELD=1`. A process with `FACTORY_SLOT_HELD` set takes none
 * - gates: the `gates` step after a coder's turn, sized by the machine's memory
 * - A held slot is the pool's pid lock `<n>/hold`, never the `<n>.lock` of the `flock` holds before it, so the two never misread each other during a deploy
 * - A factory gate run (`withSlot`) is a `priority` taker: it goes before an agent's `factory slot` run, then first in, first out
 */
import { constants, totalmem } from "node:os";
import { join } from "node:path";
import type { CommandResult } from "../base/run.ts";
import { factoryHome } from "../base/settings.ts";
import { pool, poolSize, type Pool } from "./pool.ts";
import { SLOT_NAMES, type SlotName } from "../answers.ts";

export const TEST_JOBS_ENV = "FACTORY_TEST_JOBS";
export const SLOT_HELD_ENV = "FACTORY_SLOT_HELD";
/** How often a waiting process tries the slots again. */
const POLL_MS = 1000;
const MEMORY_BYTES = totalmem();
const GIB = 2 ** 30;

export interface SlotPool {
  dir: string;
  /** How many holders run at once. */
  count: number;
  /** Added to a slotted command's environment. */
  env: Record<string, string>;
  /** This process holds a test slot already (`FACTORY_SLOT_HELD`): it takes none. */
  held: boolean;
  pollMs: number;
}

type Env = Record<string, string | undefined>;

/** Who waits in a queue: a factory gate run or a `factory slot` run. */
type SlotTaker = "gate" | "slot";

/** Each queue's size (`poolSize`): tests by cores, gates by memory (one `tsc` is about 1 GB). */
export function slotCounts(env: Env, cores: number, memoryBytes: number): Record<SlotName, number> {
  return {
    test: poolSize(env.FACTORY_SLOTS, Math.max(1, Math.floor(cores / 4) - 1)),
    gates: poolSize(env.FACTORY_GATE_SLOTS, Math.max(1, Math.round((3 * memoryBytes) / (16 * GIB)))),
  };
}

/** The queue `name` as this process's environment configures it. */
export function slotPool(name: SlotName = "test", env: Env = process.env): SlotPool {
  const cores = navigator.hardwareConcurrency;
  const count = slotCounts(env, cores, MEMORY_BYTES)[name];
  const isTest = name === "test";
  const testEnv: Record<string, string> = { [SLOT_HELD_ENV]: "1" };
  if (!env[TEST_JOBS_ENV]) testEnv[TEST_JOBS_ENV] = String(Math.max(1, Math.floor(cores / count)));
  return { dir: join(factoryHome(), `${name}-slots`), count, env: isTest ? testEnv : {}, held: isTest && (env[SLOT_HELD_ENV] ?? "") !== "", pollMs: POLL_MS };
}

/** The queue of `slots`, as the one slot pool sees it. */
function queueOf(slots: SlotPool): Pool<SlotTaker> {
  return pool<SlotTaker>({ dir: slots.dir, size: slots.count, pollMs: slots.pollMs });
}

/** Holds a free slot once this taker's queue turn came (`isGate` goes before `factory slot` runs): its release, or null when `stop()` ended the wait. */
export async function takeSlot(slots: SlotPool, stop: () => boolean = () => false, isGate = false): Promise<(() => Promise<void>) | null> {
  const queue = queueOf(slots);
  const slot = await queue.take<number>(isGate ? "gate" : "slot", { choose: () => queue.holdFree(), stop, priority: isGate });
  return slot === null ? null : () => queue.release(slot);
}

const KILLED: CommandResult = { exitCode: null, killed: true, timedOut: false, durationMs: 0, stdout: "", stdoutTruncated: false, output: "" };

/** Runs `run` holding a slot, with the pool's `env` for its command; a wait that `stop()` ends answers as a killed command. */
export async function withSlot(slots: SlotPool, stop: () => boolean, run: (env: Record<string, string>) => Promise<CommandResult>): Promise<CommandResult> {
  if (slots.held) return run({});
  const release = await takeSlot(slots, stop, true);
  if (release === null) return { ...KILLED };
  try {
    return await run(slots.env);
  } finally {
    await release();
  }
}

/** Whether one of `pids`, or a child of one (a runner's Pi runs the per-turn gates), waits in the queue of `slots` now. */
export async function slotWaiting(pids: readonly number[], slots: SlotPool): Promise<boolean> {
  if (pids.length === 0) return false;
  const waiters = await queueOf(slots).look();
  return waiters.some((waiter) => pids.includes(waiter.pid) || pids.includes(waiter.parentPid));
}

/** Which queue one of `pids` waits for now, null when none. */
export async function slotWaitingFor(pids: readonly number[]): Promise<SlotName | null> {
  for (const name of SLOT_NAMES) if (await slotWaiting(pids, slotPool(name))) return name;
  return null;
}

/** `factory slot -- <command...>`: runs `argv` holding a slot (directly with `FACTORY_SLOT_HELD` set); its exit code. */
export async function runInSlot(argv: string[], slots: SlotPool = slotPool()): Promise<number> {
  let signal: NodeJS.Signals | null = null;
  let child: ReturnType<typeof Bun.spawn> | null = null;
  const forward = (received: NodeJS.Signals) => {
    signal ??= received;
    child?.kill(received);
  };
  const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const name of signals) process.on(name, forward);
  try {
    const release = slots.held ? async () => {} : await takeSlot(slots, () => signal !== null);
    if (release === null) return 128 + (constants.signals[signal ?? "SIGTERM"] ?? 15);
    try {
      child = Bun.spawn(argv, { stdio: ["inherit", "inherit", "inherit"], env: { ...process.env, ...(slots.held ? {} : slots.env) } });
      await child.exited;
      if (child.exitCode !== null) return child.exitCode;
      const code = child.signalCode === null ? undefined : constants.signals[child.signalCode as NodeJS.Signals];
      return 128 + (code ?? 15);
    } finally {
      await release();
    }
  } finally {
    for (const name of signals) process.off(name, forward);
  }
}
