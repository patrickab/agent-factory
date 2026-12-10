/**
 * The registry side of the pi-slot pool: which pi-slot folders exist, who holds each, the machine-wide cap and the queue.
 * - The queue, `pool.lock` and the pid-lock holds are `pool.ts`'s; this module keeps the folders, the cap, LRU and eviction
 * - State under `<factory home>/pi-slots/`: per slot `<key>/` (`slot.json`, the `lease` pid lock, `host/` of the slot's
 *   host alone), besides the pool's `pool.lock` (every choice and eviction) and `waiting/`
 * - A child (an agent its slot-holding parent waits for) never queues and, when every slot is held, gets a new slot
 *   above the cap
 * - A release that leaves more slots than the cap and nobody queued removes the freed slot, back down to the cap
 * - A new slot's state is written before its folder, so the folders never pass the cap; folders are prepared and removed
 *   only by `pi-slots-folder.ts`, preparation runs outside `pool.lock` while the lease is held
 */
import { createHash } from "node:crypto";
import { totalmem } from "node:os";
import { readdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { git } from "../base/git.ts";
import { worktreePath } from "../task/launch.ts";
import { commitRestingWork } from "../task/merge.ts";
import { lockHeld, unlockFile } from "../base/lock.ts";
import { prepareSlotFolder, removeSlotFolder, type SlotCheckout } from "./pi-slots-folder.ts";
import { pool, poolSize, sizeByMemory, tryHold, type MemoryLadder, type Pool } from "./pool.ts";
import { runCommand } from "../base/run.ts";
import { sessionFile } from "../agents/agent-runs.ts";
import { sessionEntries } from "../task/runner.ts";
import { rebuild } from "../task/state.ts";
import { readTask } from "../task/tasks.ts";
import { factoryHome, repoDirName } from "../base/settings.ts";
import { stopProcesses } from "../base/spawn.ts";
import { errorText, FactoryError, writeAtomic } from "../base/util.ts";

export interface PiSlot {
  id: string;
  repo: string;
  dir: string;
  hostLock: string;
}

export interface SlotOwner {
  kind: "task" | "wave" | "plan" | "scout";
  id: string;
}

export interface SlotLease {
  slot: PiSlot;
  owner: SlotOwner;
  release(): Promise<void>;
}

export interface PiSlotsLook {
  cap: number;
  slots: { slot: PiSlot; owner: SlotOwner | null; lastUsedAt: string }[];
  waiting: SlotOwner[];
}

/** `slot.json`: the slot and its last owner; the owner holds it only while its lease is held. */
interface SlotState {
  id: string;
  repo: string;
  dir: string;
  owner: SlotOwner | null;
  lastUsedAt: string;
}

const GIB = 2 ** 30;
const CAP_BY_MEMORY: MemoryLadder = [
  { fromBytes: 0, size: 2 },
  { fromBytes: 24 * GIB, size: 10 },
  { fromBytes: 48 * GIB, size: 20 },
];
const SLOT_KEY_LENGTH = 12;
const POLL_MS = 1000;

/** The machine-wide number of pi-slot folders: `FACTORY_PI_SLOTS` when a positive integer, else by memory. */
export function piSlotCap(env: Record<string, string | undefined>, memoryBytes: number): number {
  return poolSize(env.FACTORY_PI_SLOTS, sizeByMemory(memoryBytes, CAP_BY_MEMORY));
}

const poolDir = (): string => join(factoryHome(), "pi-slots");
/** Read at each use: the factory home and the cap may change between calls. */
const slotPool = (): Pool<SlotOwner> => pool<SlotOwner>({ dir: poolDir(), size: piSlotCap(process.env, totalmem()), pollMs: POLL_MS });
const stateDir = (id: string): string => join(poolDir(), createHash("sha1").update(id).digest("hex").slice(0, SLOT_KEY_LENGTH));
const stateFile = (id: string): string => join(stateDir(id), "slot.json");
const leaseLock = (id: string): string => join(stateDir(id), "lease");

function piSlot(state: SlotState): PiSlot {
  return { id: state.id, repo: state.repo, dir: state.dir, hostLock: join(stateDir(state.id), "host", "lock") };
}

async function readStates(): Promise<SlotState[]> {
  const keys = await readdir(poolDir()).catch(() => [] as string[]);
  const states = await Promise.all(keys.map((key) => readFile(join(poolDir(), key, "slot.json"), "utf8").catch(() => null)));
  return states.filter((text) => text !== null).map((text) => JSON.parse(text) as SlotState);
}

/** A slot this process just leased, with the owner whose holder died without `release` (null: it was free). */
interface Leased {
  state: SlotState;
  deadHolder: SlotOwner | null;
}

/**
 * Commits a dead task holder's work on its branch (contract task-branch) before the pool resets or removes its folder.
 * A missing task, session or entry, or a checkout not ready, is logged and the changes stay uncommitted.
 */
async function saveDeadTaskWork(state: SlotState, deadHolder: SlotOwner | null): Promise<void> {
  if (deadHolder?.kind !== "task") return;
  try {
    const record = await readTask(deadHolder.id).catch(() => undefined);
    const session = record === undefined ? null : await sessionFile({ dir: record.sessionDir, id: record.sessionId });
    const task = rebuild(await sessionEntries(session, "factory-task"))?.task;
    if (task === undefined) {
      console.error(`pi-slot ${state.id}: no factory-task entry of task ${deadHolder.id}; its work stays uncommitted`);
      return;
    }
    const reason = await commitRestingWork(runCommand, state.dir, task);
    if (reason !== null) console.error(`pi-slot ${state.id}: the work of task ${deadHolder.id} stays uncommitted: ${reason}`);
  } catch (error) {
    throw new FactoryError("failed", `pi-slot folder, commit the dead task holder's work: ${errorText(error)}`);
  }
}

const takeLease = (id: string): Promise<boolean> => tryHold(leaseLock(id));

/**
 * A lease on a slot of `repo` whose folder is at exactly `checkout`, once this owner's queue turn came; null when
 * `stop()` turned true while queued. A `child` never queues, so it never gets null. `prefer`: the folder of the slot
 * to take while free.
 */
export async function acquireSlot(input: { repo: string; checkout: SlotCheckout; owner: SlotOwner; prefer?: string; child?: boolean; stop: () => boolean }): Promise<SlotLease | null> {
  const repo = resolve(input.repo);
  const isChild = input.child ?? false;
  const slots = slotPool();
  const choose = (): Promise<Leased | null> => chooseSlot(slots.size, repo, input.owner, input.prefer, isChild);
  const leased = await slots.take(input.owner, { choose, stop: input.stop, child: isChild });
  return leased === null ? null : await prepareLeased(leased, input.checkout, input.owner);
}

/**
 * Under `pool.lock`: the slot this owner leases now (its lease taken, `slot.json` written), or null when it must queue.
 * A child gets a new slot above the cap instead of null.
 */
async function chooseSlot(cap: number, repo: string, owner: SlotOwner, prefer: string | undefined, isChild: boolean): Promise<Leased | null> {
  const states = await readStates();
  const ofRepo = states.filter((state) => state.repo === repo);
  const preferred = ofRepo.filter((state) => state.dir === prefer);
  for (const state of [...preferred, ...ofRepo]) {
    if (await takeLease(state.id)) return { state: await writeLeased(state, owner), deadHolder: state.owner };
  }
  if (states.length >= cap) {
    const evicted = await evictLeastRecentlyUsed(states);
    if (!evicted && !isChild) return null;
  }
  const state = newSlotState(repo, ofRepo);
  if (!(await takeLease(state.id))) throw new Error(`the new pi-slot ${state.id} is leased already`);
  return { state: await writeLeased(state, owner), deadHolder: null };
}

function newSlotState(repo: string, ofRepo: SlotState[]): SlotState {
  const taken = new Set(ofRepo.map((state) => Number(state.id.slice(state.id.lastIndexOf("-") + 1))));
  let number = 1;
  while (taken.has(number)) number += 1;
  const name = `slot-${number}`;
  return { id: `${repoDirName(repo)}/${name}`, repo, dir: worktreePath(repo, name), owner: null, lastUsedAt: new Date().toISOString() };
}

async function writeLeased(state: SlotState, owner: SlotOwner): Promise<SlotState> {
  const leased = { ...state, owner, lastUsedAt: new Date().toISOString() };
  await writeAtomic(stateFile(state.id), JSON.stringify(leased));
  return leased;
}

/** Evicts the least recently used free slot of any repository: whether one was free. */
async function evictLeastRecentlyUsed(states: SlotState[]): Promise<boolean> {
  const oldestFirst = [...states].sort((a, b) => a.lastUsedAt.localeCompare(b.lastUsedAt));
  for (const state of oldestFirst) {
    if (!(await takeLease(state.id))) continue;
    try {
      await saveDeadTaskWork(state, state.owner);
    } catch (error) {
      await unlockFile(leaseLock(state.id));
      throw error;
    }
    await removeSlot(state);
    return true;
  }
  return false;
}

/** Ends the slot's host, removes its folder, then its state (and so the lease this process holds). */
async function removeSlot(state: SlotState): Promise<void> {
  const { hostLock } = piSlot(state);
  await stopProcesses(async () => ((await lockHeld(hostLock)) ? [await lockPid(hostLock)] : []), `the host of pi-slot ${state.id}`);
  await removeSlotFolder(state.repo, state.dir);
  await rm(stateDir(state.id), { recursive: true, force: true });
}

async function lockPid(path: string): Promise<number> {
  return Number((await readFile(path, "utf8")).split(" ")[0]);
}

/** Prepares the leased slot's folder; a failure removes the slot, so the next acquire starts from a new folder. */
async function prepareLeased({ state, deadHolder }: Leased, checkout: SlotCheckout, owner: SlotOwner): Promise<SlotLease> {
  try {
    await saveDeadTaskWork(state, deadHolder);
    await prepareSlotFolder(state.repo, state.dir, checkout);
  } catch (error) {
    await slotPool().withLock(() => removeSlot(state));
    throw error;
  }
  let isReleased = false;
  const release = async (): Promise<void> => {
    if (isReleased) return;
    isReleased = true;
    try {
      try {
        await git(runCommand, state.dir, ["checkout", "--quiet", "--detach"]);
      } finally {
        try {
          await writeAtomic(stateFile(state.id), JSON.stringify({ ...state, owner: null, lastUsedAt: new Date().toISOString() }));
        } finally {
          await unlockFile(leaseLock(state.id));
        }
      }
    } finally {
      const slots = slotPool();
      await slots.withLock(() => shrinkToCap(slots, state));
    }
  };
  return { slot: piSlot(state), owner, release };
}

/** Under `pool.lock`: removes the freed slot while the pool holds more slots than the cap and nobody is queued. */
async function shrinkToCap(slots: Pool<SlotOwner>, state: SlotState): Promise<void> {
  const isAboveCap = (await readStates()).length > slots.size;
  if (!isAboveCap || (await slots.look()).length > 0) return;
  if (await takeLease(state.id)) await removeSlot(state);
}

/** The pool as it is, read without a lock. */
export async function lookPiSlots(): Promise<PiSlotsLook> {
  const states = await readStates();
  const slots = await Promise.all(
    states.map(async (state) => ({ slot: piSlot(state), owner: (await lockHeld(leaseLock(state.id))) ? state.owner : null, lastUsedAt: state.lastUsedAt })),
  );
  const slotsPool = slotPool();
  const waiting = (await slotsPool.look()).map((waiter) => waiter.owner);
  return { cap: slotsPool.size, slots, waiting };
}
