/**
 * The registry side of the pi-slot pool: which pi-slot folders exist, who holds each, the machine-wide cap and the queue.
 * - State under `<factory home>/pi-slots/`: per slot `<key>/` (`slot.json`, the `lease` pid lock, `host/` of the slot's
 *   host alone), `pool.lock` that serialises every choice and eviction, `waiting/` with the queue markers
 * - A lease is a pid lock (`lockFile`): a holder that dies frees its slot
 * - Only the head of the queue chooses, first in first out; a marker is written only once a first look found no slot,
 *   and a marker whose process died is removed; `writeMarker`/`liveMarkers` serve the preview pool's queue too
 * - A child (an agent its slot-holding parent waits for) never queues: it chooses at once and, when every slot is held,
 *   gets a new slot above the cap, since parents waiting for their children could deadlock the factory
 * - A release that leaves more slots than the cap and nobody queued removes the freed slot, back down to the cap
 * - A new slot's state is written before its folder, so the folders never pass the cap; folders are prepared and removed
 *   only by `pi-slots-folder.ts`, preparation runs outside `pool.lock` while the lease is held
 */
import { createHash } from "node:crypto";
import { totalmem } from "node:os";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { git } from "./git.ts";
import { worktreePath } from "./launch.ts";
import { commitRestingWork } from "./merge.ts";
import { lockFile, lockHeld, procAlive, procStart, unlockFile, withLock } from "./lock.ts";
import { prepareSlotFolder, removeSlotFolder, type SlotCheckout } from "./pi-slots-folder.ts";
import { runCommand } from "./run.ts";
import type { SlotName } from "./test-slots.ts";
import { sessionEntries, sessionFilePath } from "./runner.ts";
import { rebuild } from "./state.ts";
import { readTask } from "./tasks.ts";
import { factoryHome, repoDirName } from "./settings.ts";
import { stopProcesses } from "./spawn.ts";
import { errorText, FactoryError, isBusy, writeAtomic } from "./util.ts";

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

/** What a runner waits for: a test-slots queue or a pi-slot. */
export type SlotWait = SlotName | "pi-slot";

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
const SMALL_MACHINE_BYTES = 24 * GIB;
const MEDIUM_MACHINE_BYTES = 48 * GIB;
const SMALL_MACHINE_CAP = 2;
const MEDIUM_MACHINE_CAP = 10;
const LARGE_MACHINE_CAP = 20;
const SLOT_KEY_LENGTH = 12;
const POLL_MS = 1000;
/** An eviction under `pool.lock` may wait for a host to end: SIGTERM, SIGKILL after 10 s, an error after 10 s more. */
const POOL_LOCK_WAIT_MS = 60_000;

/** The machine-wide number of pi-slot folders: `FACTORY_PI_SLOTS` when a positive integer, else by memory. */
export function piSlotCap(env: Record<string, string | undefined>, memoryBytes: number): number {
  const override = env.FACTORY_PI_SLOTS?.trim() ?? "";
  if (/^\d+$/.test(override) && Number(override) > 0) return Number(override);
  if (memoryBytes < SMALL_MACHINE_BYTES) return SMALL_MACHINE_CAP;
  if (memoryBytes < MEDIUM_MACHINE_BYTES) return MEDIUM_MACHINE_CAP;
  return LARGE_MACHINE_CAP;
}

const poolDir = (): string => join(factoryHome(), "pi-slots");
const waitingDir = (): string => join(poolDir(), "waiting");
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
    const sessionFile = record === undefined ? undefined : await sessionFilePath(record.sessionDir, record.sessionId);
    const task = rebuild(await sessionEntries(sessionFile, "factory-task"))?.task;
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

/** Takes the slot's lease when no live process holds it: whether it was taken. */
async function takeLease(id: string): Promise<boolean> {
  try {
    await lockFile(leaseLock(id), `pi-slot ${id} is leased`);
    return true;
  } catch (error) {
    if (isBusy(error)) return false;
    throw error;
  }
}

/**
 * A lease on a slot of `repo` whose folder is at exactly `checkout`, once this owner's queue turn came; null when
 * `stop()` turned true while queued. A `child` never queues, so it never gets null. `prefer`: the folder of the slot
 * to take while free.
 */
export async function acquireSlot(input: { repo: string; checkout: SlotCheckout; owner: SlotOwner; prefer?: string; child?: boolean; stop: () => boolean }): Promise<SlotLease | null> {
  const repo = resolve(input.repo);
  const isChild = input.child ?? false;
  const choose = (): Promise<Leased | null> => withPoolLock(() => chooseSlot(repo, input.owner, input.prefer, isChild));
  await mkdir(waitingDir(), { recursive: true });
  if (isChild) {
    const leased = await choose();
    if (leased === null) throw new Error(`a child found no pi-slot for ${input.owner.kind} ${input.owner.id}`);
    return await prepareLeased(leased, input.checkout, input.owner);
  }
  let marker: string | null = null;
  try {
    for (;;) {
      const queue = await liveMarkers<SlotOwner>(waitingDir());
      const isOurTurn = queue.length === 0 || queue[0]?.name === marker;
      const leased = isOurTurn ? await choose() : null;
      if (leased !== null) return await prepareLeased(leased, input.checkout, input.owner);
      if (input.stop()) return null;
      if (marker === null) marker = await writeMarker(waitingDir(), input.owner);
      else await Bun.sleep(POLL_MS);
    }
  } finally {
    if (marker !== null) await rm(join(waitingDir(), marker), { force: true });
  }
}

function withPoolLock<T>(run: () => Promise<T>): Promise<T> {
  return withLock(join(poolDir(), "pool.lock"), "the pi-slot pool is busy", POOL_LOCK_WAIT_MS, run);
}

/**
 * Under `pool.lock`: the slot this owner leases now (its lease taken, `slot.json` written), or null when it must queue.
 * A child gets a new slot above the cap instead of null.
 */
async function chooseSlot(repo: string, owner: SlotOwner, prefer: string | undefined, isChild: boolean): Promise<Leased | null> {
  const states = await readStates();
  const ofRepo = states.filter((state) => state.repo === repo);
  const preferred = ofRepo.filter((state) => state.dir === prefer);
  for (const state of [...preferred, ...ofRepo]) {
    if (await takeLease(state.id)) return { state: await writeLeased(state, owner), deadHolder: state.owner };
  }
  if (states.length >= piSlotCap(process.env, totalmem())) {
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
    await withPoolLock(() => removeSlot(state));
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
      await withPoolLock(() => shrinkToCap(state));
    }
  };
  return { slot: piSlot(state), owner, release };
}

/** Under `pool.lock`: removes the freed slot while the pool holds more slots than the cap and nobody is queued. */
async function shrinkToCap(state: SlotState): Promise<void> {
  const isAboveCap = (await readStates()).length > piSlotCap(process.env, totalmem());
  if (!isAboveCap || (await liveMarkers(waitingDir())).length > 0) return;
  if (await takeLease(state.id)) await removeSlot(state);
}

/** The pool as it is, read without a lock. */
export async function lookPiSlots(): Promise<PiSlotsLook> {
  const states = await readStates();
  const slots = await Promise.all(
    states.map(async (state) => ({ slot: piSlot(state), owner: (await lockHeld(leaseLock(state.id))) ? state.owner : null, lastUsedAt: state.lastUsedAt })),
  );
  const waiting = (await liveMarkers<SlotOwner>(waitingDir())).map((marker) => marker.owner);
  return { cap: piSlotCap(process.env, totalmem()), slots, waiting };
}

/** A queue marker of `queueDir`: its file name (`<pid>-<start>-<uuid>`), who waits and since when. */
interface Marker<Owner> {
  name: string;
  owner: Owner;
  at: number;
}

/** Joins the queue of `queueDir` (it exists) as `owner`: the marker's name. */
export async function writeMarker<Owner>(queueDir: string, owner: Owner): Promise<string> {
  const start = await procStart(process.pid);
  if (start === null) throw new Error(`cannot read the start time of process ${process.pid}`);
  const name = `${process.pid}-${start}-${crypto.randomUUID()}`;
  const marker: Omit<Marker<Owner>, "name"> = { owner, at: Date.now() };
  await writeFile(join(queueDir, name), JSON.stringify(marker), "utf8");
  return name;
}

/** The queue of `queueDir`: markers of live processes, oldest first; the others are removed. */
export async function liveMarkers<Owner>(queueDir: string): Promise<Marker<Owner>[]> {
  const markers: Marker<Owner>[] = [];
  for (const name of await readdir(queueDir).catch(() => [] as string[])) {
    const [pid = "", start = ""] = name.split("-");
    if (!(await procAlive(Number(pid), start))) {
      await rm(join(queueDir, name), { force: true });
      continue;
    }
    // A marker still being written reads empty: it joins the queue at the next look.
    const text = await readFile(join(queueDir, name), "utf8").catch(() => "");
    if (text !== "") markers.push({ name, ...(JSON.parse(text) as Omit<Marker<Owner>, "name">) });
  }
  return markers.sort((a, b) => a.at - b.at);
}
