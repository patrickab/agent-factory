/**
 * The registry side of the pi-slot pool: which pi-slot folders exist, who holds each, the machine-wide cap and the queue.
 * - The queue, `pool.lock` and the pid-lock holds are `pool.ts`'s; this module keeps the folders, the cap, LRU and eviction
 * - State under `<factory home>/pi-slots/`: per slot `<key>/` (`slot.json`, the `lease` pid lock, `host/` of the slot's
 *   host alone), besides the pool's `pool.lock` (every choice and eviction) and `waiting/`
 * - A child (an agent its slot-holding parent waits for) never queues and, when every slot is held, gets a new slot
 *   above the cap
 * - A pin never consults the queue: it may take a just-freed slot ahead of acquirers already queued
 * - A release that leaves more slots than the cap and nobody queued removes the freed slot, back down to the cap
 * - Before a slot's folder is reset or removed, the work its dead holder left is saved by the acquirer's
 *   `saveDeadHolderWork` (a task's: `saveDeadTaskWork` of `task/merge.ts`), so every acquirer passes it
 * - A new slot's state is written before its folder, so the folders never pass the cap; folders are prepared and removed
 *   only by `pi-slots-folder.ts`, preparation runs outside `pool.lock` while the lease is held
 * - A pin (`pinSlot`) holds a slot for its owner without a living process: `pinned` in `slot.json`, its lease lock
 *   freed. A pinned slot counts in the cap but is never chosen, evicted, reset, removed or saved as a dead holder's;
 *   it is written and its lease unlocked under `pool.lock`, since a chooser reads the states before it takes a lease
 */
import { createHash } from "node:crypto";
import { totalmem } from "node:os";
import { readdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { git, worktreePath } from "../base/git.ts";
import { lockHeld, unlockFile } from "../base/lock.ts";
import { prepareSlotFolder, removeSlotFolder, type SlotCheckout, type SlotDependencies } from "./pi-slots-folder.ts";
import { pool, poolSize, sizeByMemory, tryHold, type MemoryLadder, type Pool } from "./pool.ts";
import { runCommand } from "../base/run.ts";
import { factoryHome, repoDirName } from "../base/settings.ts";
import { stopProcesses } from "../base/spawn.ts";
import { writeAtomic } from "../base/util.ts";

export interface PiSlot {
  id: string;
  repo: string;
  dir: string;
  hostLock: string;
}

export interface SlotOwner {
  kind: "task" | "wave" | "plan" | "scout" | "workspace";
  id: string;
}

export interface SlotLease {
  slot: PiSlot;
  owner: SlotOwner;
  release(): Promise<void>;
}

/** Saves what `deadHolder`, which died holding `slot` without `release`, left in its folder; throws to keep the folder. */
export type SaveDeadHolderWork = (slot: PiSlot, deadHolder: SlotOwner) => Promise<void>;

export interface PiSlotsLook {
  cap: number;
  slots: { slot: PiSlot; owner: SlotOwner | null; lastUsedAt: string }[];
  waiting: SlotOwner[];
}

/** `slot.json`: the slot and its last owner; the owner holds it while its lease is held or while it is `pinned`. */
interface SlotState {
  id: string;
  repo: string;
  dir: string;
  owner: SlotOwner | null;
  lastUsedAt: string;
  pinned?: boolean;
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

const isPinned = (state: SlotState): boolean => state.pinned === true;
const isPinnedTo = (state: SlotState, owner: SlotOwner): boolean =>
  isPinned(state) && state.owner?.kind === owner.kind && state.owner.id === owner.id;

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

async function saveDeadHolderWork(save: SaveDeadHolderWork, state: SlotState, deadHolder: SlotOwner | null): Promise<void> {
  if (deadHolder !== null) await save(piSlot(state), deadHolder);
}

const takeLease = (id: string): Promise<boolean> => tryHold(leaseLock(id));

/**
 * A lease on a slot of `repo` whose folder is at exactly `checkout`, once this owner's queue turn came; null when
 * `stop()` turned true while queued. A `child` never queues, so it never gets null. `prefer`: the folder of the slot
 * to take while free. `saveDeadHolderWork` runs on every slot whose holder died, also on one evicted for this lease.
 * `dependencies`: the links the folder's `.deps/` holds (absent: none).
 */
export async function acquireSlot(input: {
  repo: string;
  checkout: SlotCheckout;
  dependencies?: SlotDependencies;
  owner: SlotOwner;
  prefer?: string;
  child?: boolean;
  stop: () => boolean;
  saveDeadHolderWork: SaveDeadHolderWork;
}): Promise<SlotLease | null> {
  const repo = resolve(input.repo);
  const isChild = input.child ?? false;
  const slots = slotPool();
  const choose = (): Promise<Leased | null> => chooseSlot(slots.size, repo, input, isChild);
  const leased = await slots.take(input.owner, { choose, stop: input.stop, child: isChild });
  return leased === null ? null : await prepareLeased(leased, input);
}

/** Leases a slot of `repo` at `checkout` at once and pins it to `owner`; null when no slot is free or evictable within the cap (never queues, never above the cap). */
export async function pinSlot(input: {
  repo: string;
  checkout: SlotCheckout;
  dependencies?: SlotDependencies;
  owner: SlotOwner;
  saveDeadHolderWork: SaveDeadHolderWork;
}): Promise<PiSlot | null> {
  const slots = slotPool();
  const leased = await slots.withLock(() => chooseSlot(slots.size, resolve(input.repo), input, false));
  if (leased === null) return null;
  const { slot } = await prepareLeased(leased, input);
  await slots.withLock(async () => {
    await writeAtomic(stateFile(slot.id), JSON.stringify({ ...leased.state, pinned: true }));
    await unlockFile(leaseLock(slot.id));
  });
  return slot;
}

/** The slot pinned to `owner`; null when none. */
export async function pinnedSlot(owner: SlotOwner): Promise<PiSlot | null> {
  const state = (await readStates()).find((candidate) => isPinnedTo(candidate, owner));
  return state === undefined ? null : piSlot(state);
}

/** Frees the slot pinned to `owner` as a lease's release does (checkout detached, owner cleared, shrink to the cap); nothing when none is pinned. */
export async function unpinSlot(owner: SlotOwner): Promise<void> {
  const state = (await readStates()).find((candidate) => isPinnedTo(candidate, owner));
  if (state !== undefined) await freeSlot(state);
}

/**
 * Under `pool.lock`: the slot this owner leases now (its lease taken, `slot.json` written), or null when it must queue.
 * A child gets a new slot above the cap instead of null.
 */
async function chooseSlot(
  cap: number,
  repo: string,
  { owner, prefer, saveDeadHolderWork: save }: { owner: SlotOwner; prefer?: string; saveDeadHolderWork: SaveDeadHolderWork },
  isChild: boolean,
): Promise<Leased | null> {
  const states = await readStates();
  const ofRepo = states.filter((state) => state.repo === repo);
  const unpinnedOfRepo = ofRepo.filter((state) => !isPinned(state));
  const preferred = unpinnedOfRepo.filter((state) => state.dir === prefer);
  for (const state of [...preferred, ...unpinnedOfRepo]) {
    if (await takeLease(state.id)) return { state: await writeLeased(state, owner), deadHolder: state.owner };
  }
  if (states.length >= cap) {
    const evicted = await evictLeastRecentlyUsed(states, save);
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
async function evictLeastRecentlyUsed(states: SlotState[], save: SaveDeadHolderWork): Promise<boolean> {
  const oldestFirst = states.filter((state) => !isPinned(state)).sort((a, b) => a.lastUsedAt.localeCompare(b.lastUsedAt));
  for (const state of oldestFirst) {
    if (!(await takeLease(state.id))) continue;
    try {
      await saveDeadHolderWork(save, state, state.owner);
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
async function prepareLeased(
  { state, deadHolder }: Leased,
  { checkout, dependencies, owner, saveDeadHolderWork: save }: { checkout: SlotCheckout; dependencies?: SlotDependencies; owner: SlotOwner; saveDeadHolderWork: SaveDeadHolderWork },
): Promise<SlotLease> {
  try {
    await saveDeadHolderWork(save, state, deadHolder);
    await prepareSlotFolder(state.repo, state.dir, checkout, dependencies);
  } catch (error) {
    await slotPool().withLock(() => removeSlot(state));
    throw error;
  }
  let isReleased = false;
  const release = async (): Promise<void> => {
    if (isReleased) return;
    isReleased = true;
    await freeSlot(state);
  };
  return { slot: piSlot(state), owner, release };
}

/** Detaches the slot's checkout, clears its owner and pin, unlocks its lease, then shrinks the pool to the cap. */
async function freeSlot(state: SlotState): Promise<void> {
  try {
    try {
      await git(runCommand, state.dir, ["checkout", "--quiet", "--detach"]);
    } finally {
      try {
        const free: SlotState = { id: state.id, repo: state.repo, dir: state.dir, owner: null, lastUsedAt: new Date().toISOString() };
        await writeAtomic(stateFile(state.id), JSON.stringify(free));
      } finally {
        await unlockFile(leaseLock(state.id));
      }
    }
  } finally {
    const slots = slotPool();
    await slots.withLock(() => shrinkToCap(slots, state));
  }
}

/** Under `pool.lock`: removes the freed slot while the pool holds more slots than the cap and nobody is queued. */
async function shrinkToCap(slots: Pool<SlotOwner>, state: SlotState): Promise<void> {
  const states = await readStates();
  const isAboveCap = states.length > slots.size;
  const isPinnedSince = states.some((current) => current.id === state.id && isPinned(current));
  if (!isAboveCap || isPinnedSince || (await slots.look()).length > 0) return;
  if (await takeLease(state.id)) await removeSlot(state);
}

/** The pool as it is, read without a lock. */
export async function lookPiSlots(): Promise<PiSlotsLook> {
  const states = await readStates();
  const slots = await Promise.all(
    states.map(async (state) => {
      const isHeld = isPinned(state) || (await lockHeld(leaseLock(state.id)));
      return { slot: piSlot(state), owner: isHeld ? state.owner : null, lastUsedAt: state.lastUsedAt };
    }),
  );
  const slotsPool = slotPool();
  const waiting = (await slotsPool.look()).map((waiter) => waiter.owner);
  return { cap: slotsPool.size, slots, waiting };
}
