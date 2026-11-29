/**
 * Queues shared machine-wide by every repository this factory serves, so runs share the machine instead of each taking all of it.
 * Each queue (`SlotName`) has its slots under `<factory home>/<name>-slots` and a size (`slotCounts`):
 * - test: every merge gate command (except `gates` commands inside `mergeWorktree`, which hold a gates slot) and `factory slot -- <cmd>` holds one; the command gets `FACTORY_TEST_JOBS` =
 *   cores / size and `FACTORY_SLOT_HELD=1`. A process with `FACTORY_SLOT_HELD` set takes none
 * - gates: the `gates` step after a coder's turn (one `tsc` is about 1 GB), sized by the machine's memory
 * - agent: every coder, wave reviewer and scout
 * - A slot is a lock file held by a `flock` child while its stdin is open: a holder that dies frees its slot
 * - A taker leaves a marker in `waiting/` until it holds a slot; the oldest live marker takes the next free slot, so
 *   takers run in the order they asked, except that a factory gate run (`withSlot`, marker ending in `-gate`) goes
 *   before an agent's `factory slot` run. A marker whose process died (`procAlive`) is removed
 */
import { constants, totalmem } from "node:os";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CommandResult } from "./run.ts";
import { factoryHome } from "./settings.ts";
import { procAlive, procStart } from "./lock.ts";

export const SLOT_NAMES = ["test", "gates", "agent"] as const;
export type SlotName = (typeof SLOT_NAMES)[number];
export const TEST_JOBS_ENV = "FACTORY_TEST_JOBS";
export const SLOT_HELD_ENV = "FACTORY_SLOT_HELD";
/** Set in the environment of a running agent: a scout it starts runs on its slot and takes none. */
export const AGENT_HELD_ENV = "FACTORY_AGENT_HELD";
/** How often a waiting process tries the slots again. */
const POLL_MS = 1000;
const MEMORY_BYTES = totalmem();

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

function positive(text: string | undefined): number | null {
  return text !== undefined && /^\d+$/.test(text.trim()) && Number(text) > 0 ? Number(text) : null;
}

/** Each queue's size: its environment override when a positive integer, else its default. */
export function slotCounts(env: Env, cores: number, memoryBytes: number): Record<SlotName, number> {
  return {
    test: positive(env.FACTORY_SLOTS) ?? Math.max(1, Math.floor(cores / 4) - 1),
    gates: positive(env.FACTORY_GATE_SLOTS) ?? Math.max(1, Math.round((3 * memoryBytes) / (16 * 2 ** 30))),
    agent: positive(env.FACTORY_AGENTS) ?? Math.max(2, Math.floor(0.8 * cores)),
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

/** Takes the lock `path` if it is free: its release, else null. */
async function tryLock(path: string): Promise<(() => Promise<void>) | null> {
  const child = Bun.spawn(["flock", "-n", path, "sh", "-c", "echo locked; read _"], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  const reader = child.stdout.getReader();
  const { value } = await reader.read();
  reader.releaseLock();
  if (value === undefined || !new TextDecoder().decode(value).startsWith("locked")) {
    child.kill();
    await child.exited;
    return null;
  }
  return async () => {
    child.stdin.end();
    await child.exited;
  };
}

/** Takes a free slot once no taker before it waits (`isGate` goes before agent runs): its release, or null when `stop()` ended the wait. */
export async function takeSlot(pool: SlotPool, stop: () => boolean = () => false, isGate = false): Promise<(() => Promise<void>) | null> {
  const waiting = join(pool.dir, "waiting");
  await mkdir(waiting, { recursive: true });
  // Written only once a first look found no slot: a taker that never waits never shows as waiting.
  let marker: string | null = null;
  try {
    for (;;) {
      const queue = await liveMarkers(waiting);
      if (queue.length === 0 || queue[0] === marker) {
        for (let n = 0; n < pool.count; n++) {
          const release = await tryLock(join(pool.dir, `${n}.lock`));
          if (release !== null) return release;
        }
      }
      if (stop()) return null;
      if (marker === null) {
        marker = `${process.pid}-${(await procStart(process.pid)) ?? "0"}-${process.ppid}-${crypto.randomUUID()}${isGate ? GATE_SUFFIX : ""}`;
        await writeFile(join(waiting, marker), "", "utf8");
      } else await Bun.sleep(pool.pollMs);
    }
  } finally {
    if (marker !== null) await rm(join(waiting, marker), { force: true });
  }
}

const GATE_SUFFIX = "-gate";

/** The markers in `waiting` whose process lives, gates first, then oldest first; the others are removed. */
async function liveMarkers(waiting: string): Promise<string[]> {
  const live: { name: string; at: number; isGate: boolean }[] = [];
  for (const name of await readdir(waiting).catch(() => [] as string[])) {
    const [pid = "", start = ""] = name.split("-");
    const at = await stat(join(waiting, name)).then((file) => file.mtimeMs, () => null);
    if (at === null) continue;
    if (await procAlive(Number(pid), start)) live.push({ name, at, isGate: name.endsWith(GATE_SUFFIX) });
    else await rm(join(waiting, name), { force: true });
  }
  return live.sort((a, b) => Number(b.isGate) - Number(a.isGate) || a.at - b.at || a.name.localeCompare(b.name)).map((marker) => marker.name);
}

const KILLED: CommandResult = { exitCode: null, killed: true, timedOut: false, durationMs: 0, stdout: "", stdoutTruncated: false, output: "" };

/** How many slots of `pool` nobody holds now; each is tried and let go at once. */
export async function freeSlots(pool: SlotPool): Promise<number> {
  await mkdir(pool.dir, { recursive: true });
  let free = 0;
  for (let n = 0; n < pool.count; n++) {
    const release = await tryLock(join(pool.dir, `${n}.lock`));
    if (release === null) continue;
    await release();
    free++;
  }
  return free;
}

/** Runs `run` holding a slot, with the pool's `env` for its command; a wait that `stop()` ends answers as a killed command. */
export async function withSlot(pool: SlotPool, stop: () => boolean, run: (env: Record<string, string>) => Promise<CommandResult>): Promise<CommandResult> {
  if (pool.held) return run({});
  const release = await takeSlot(pool, stop, true);
  if (release === null) return { ...KILLED };
  try {
    return await run(pool.env);
  } finally {
    await release();
  }
}

/** Whether one of `pids`, or a child of one (a runner's Pi runs the per-turn gates), waits for a slot of the pool in `dir` now. */
export async function slotWaiting(pids: readonly number[], dir: string): Promise<boolean> {
  if (pids.length === 0) return false;
  const isOfPids = (name: string) => {
    const [pid, , parent] = name.split("-").map(Number);
    return pids.includes(pid) || pids.includes(parent);
  };
  return (await liveMarkers(join(dir, "waiting"))).some(isOfPids);
}

/** Which queue one of `pids` waits for now, null when none. */
export async function slotWaitingFor(pids: readonly number[]): Promise<SlotName | null> {
  for (const name of SLOT_NAMES) if (await slotWaiting(pids, slotPool(name).dir)) return name;
  return null;
}

/** `factory slot -- <command...>`: runs `argv` holding a slot (directly with `FACTORY_SLOT_HELD` set); its exit code. */
export async function runInSlot(argv: string[], pool: SlotPool = slotPool()): Promise<number> {
  let signal: NodeJS.Signals | null = null;
  let child: ReturnType<typeof Bun.spawn> | null = null;
  const forward = (received: NodeJS.Signals) => {
    signal ??= received;
    child?.kill(received);
  };
  const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const name of signals) process.on(name, forward);
  try {
    const release = pool.held ? async () => {} : await takeSlot(pool, () => signal !== null);
    if (release === null) return 128 + (constants.signals[signal ?? "SIGTERM"] ?? 15);
    try {
      child = Bun.spawn(argv, { stdio: ["inherit", "inherit", "inherit"], env: { ...process.env, ...(pool.held ? {} : pool.env) } });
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
