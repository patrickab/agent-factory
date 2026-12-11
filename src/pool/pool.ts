/**
 * The one slot queue (contract slot-pool): pi-slots and the test and gates queues are built on it.
 * - State under the pool's `dir`: `pool.lock` serialises every choice, `waiting/` holds the queue markers,
 *   `<n>/hold` holds numbered slot n (`holdFree`)
 * - Only the head of the queue chooses, under `pool.lock`; `priority` takers (a factory gate run) go before every
 *   other, then first in, first out. A marker is written only once a first look found nothing free, so a taker that
 *   never waits never shows as waiting; a marker whose process died is removed
 * - A marker's name is `<pid>-<start>-<parent pid>-<uuid>`: `look` tells who waits by pid and parent pid
 * - A `child` never queues: it chooses at once, since parents waiting for their children could deadlock the factory
 * - Every hold is a pid lock (`lockFile`): a holder that dies frees its slot
 * - A taker's `wait` replaces the sleep between looks once its marker is written (the merge queue brings the target
 *   in while it waits)
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lockFile, lockHeld, procAlive, procStart, unlockFile, withLock } from "../base/lock.ts";
import { isBusy } from "../base/util.ts";

/** A taker that waits in the queue, read from its marker. */
export interface Waiter<Owner> {
  name: string;
  owner: Owner;
  pid: number;
  parentPid: number;
  priority: boolean;
  at: number;
}

export interface TakeOptions<Taken> {
  /** Under `pool.lock`: what the taker gets now, null when it must wait. */
  choose: () => Promise<Taken | null>;
  /** Turns true to end the wait: `take` answers null. */
  stop: () => boolean;
  /** Instead of sleeping `pollMs` between looks: the taker's own work while it waits; true ends the wait as `stop` does. */
  wait?: () => Promise<boolean>;
  child?: boolean;
  priority?: boolean;
}

export interface Pool<Owner> {
  dir: string;
  size: number;
  /** What `choose` gave, once this taker's queue turn came; null when `stop()` or `wait` turned true while waiting. */
  take<Taken>(owner: Owner, options: TakeOptions<Taken>): Promise<Taken | null>;
  /** The queue as it is: priority takers first, then oldest first. */
  look(): Promise<Waiter<Owner>[]>;
  withLock<T>(run: () => Promise<T>): Promise<T>;
  /** Holds the first free of the numbered slots in `order` (default 1 to `size`): its number, null when all are held. */
  holdFree(order?: readonly number[]): Promise<number | null>;
  release(slot: number): Promise<void>;
  isHeld(slot: number): Promise<boolean>;
}

/** Memory bounds and the size from each on, ascending from 0: a machine gets the size of the last bound it reaches. */
export type MemoryLadder = readonly { fromBytes: number; size: number }[];

/** An eviction under `pool.lock` may wait for a pi-slot's host to end: SIGTERM, SIGKILL after 10 s, an error after 10 s more. */
const POOL_LOCK_WAIT_MS = 60_000;

/** The one size rule: `override` (an env value) when a positive integer, else `fallback`. */
export function poolSize(override: string | undefined, fallback: number): number {
  const text = override?.trim() ?? "";
  return /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : fallback;
}

export function sizeByMemory(memoryBytes: number, ladder: MemoryLadder): number {
  const reached = ladder.filter((step) => memoryBytes >= step.fromBytes).at(-1);
  if (reached === undefined) throw new Error(`the memory ladder ${JSON.stringify(ladder)} has no step for ${memoryBytes} bytes`);
  return reached.size;
}

/** Takes the pid lock `path` when no live process holds it: whether it was taken. */
export async function tryHold(path: string): Promise<boolean> {
  try {
    await lockFile(path, `${path} is held`);
    return true;
  } catch (error) {
    if (isBusy(error)) return false;
    throw error;
  }
}

export function pool<Owner>({ dir, size, pollMs }: { dir: string; size: number; pollMs: number }): Pool<Owner> {
  const waitingDir = join(dir, "waiting");
  const holdPath = (slot: number): string => join(dir, String(slot), "hold");
  const withPoolLock = <T>(run: () => Promise<T>): Promise<T> => withLock(join(dir, "pool.lock"), `the pool ${dir} is busy`, POOL_LOCK_WAIT_MS, run);

  const look = async (): Promise<Waiter<Owner>[]> => {
    const waiters: Waiter<Owner>[] = [];
    for (const name of await readdir(waitingDir).catch(() => [] as string[])) {
      const [pid = "", start = "", parentPid = ""] = name.split("-");
      if (!(await procAlive(Number(pid), start))) {
        await rm(join(waitingDir, name), { force: true });
        continue;
      }
      // A marker still being written reads empty: it joins the queue at the next look.
      const text = await readFile(join(waitingDir, name), "utf8").catch(() => "");
      if (text === "") continue;
      const marker = JSON.parse(text) as Pick<Waiter<Owner>, "owner" | "priority" | "at">;
      waiters.push({ name, pid: Number(pid), parentPid: Number(parentPid), ...marker });
    }
    return waiters.sort((a, b) => Number(b.priority) - Number(a.priority) || a.at - b.at || a.name.localeCompare(b.name));
  };

  const writeMarker = async (owner: Owner, priority: boolean): Promise<string> => {
    const start = await procStart(process.pid);
    if (start === null) throw new Error(`cannot read the start time of process ${process.pid}`);
    const name = `${process.pid}-${start}-${process.ppid}-${crypto.randomUUID()}`;
    await writeFile(join(waitingDir, name), JSON.stringify({ owner, priority, at: Date.now() }), "utf8");
    return name;
  };

  const take = async <Taken>(owner: Owner, { choose, stop, wait, child = false, priority = false }: TakeOptions<Taken>): Promise<Taken | null> => {
    await mkdir(waitingDir, { recursive: true });
    if (child) {
      const taken = await withPoolLock(choose);
      if (taken === null) throw new Error(`a child found nothing free in the pool ${dir}`);
      return taken;
    }
    let marker: string | null = null;
    try {
      for (;;) {
        const queue = await look();
        const isOurTurn = queue.length === 0 || queue[0]?.name === marker;
        const taken = isOurTurn ? await withPoolLock(choose) : null;
        if (taken !== null) return taken;
        if (stop()) return null;
        if (marker === null) marker = await writeMarker(owner, priority);
        else if (wait === undefined) await Bun.sleep(pollMs);
        else if (await wait()) return null;
      }
    } finally {
      if (marker !== null) await rm(join(waitingDir, marker), { force: true });
    }
  };

  const holdFree = async (order: readonly number[] = Array.from({ length: size }, (_, index) => index + 1)): Promise<number | null> => {
    for (const slot of order) if (await tryHold(holdPath(slot))) return slot;
    return null;
  };

  return {
    dir,
    size,
    take,
    look,
    withLock: withPoolLock,
    holdFree,
    release: (slot) => unlockFile(holdPath(slot)),
    isHeld: (slot) => lockHeld(holdPath(slot)),
  };
}
