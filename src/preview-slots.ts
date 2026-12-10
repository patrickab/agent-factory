/**
 * The factory's pool of warm preview slots (contracts preview-slots, preview-pool-api): each slot serves one snapshot
 * of a caller's working tree through the repository's `preview_slot.runner` on a fixed port and database.
 * - State under `<factory home>/preview-slots/`: per slot `<n>/slot.json`, the `<n>/hold` pid lock (a holder that dies
 *   frees its slot), `<n>/runner.log`; `pool.lock` serialises choosing a slot, `waiting/` holds the queue markers of
 *   pi-slots' queue (`writeMarker`/`liveMarkers`)
 * - A process holds at most one slot (`heldSlot`): its next claim switches that slot again
 * - The runner restarts only when it is dead, the repository or argv changed, or the diff touches `restart_files`;
 *   else it keeps serving while the folder switches under it (hot reload). The folder keeps git-ignored files
 * - Ports never hit the owner's dev instance or the backend's previews (`isReservedPort`): such a base is an error
 */
import { totalmem } from "node:os";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadTaskFiles, protectedPaths } from "./config.ts";
import { git, primaryCheckout, snapshotCommit } from "./git.ts";
import { worktreePath } from "./launch.ts";
import { lockFile, lockHeld, procAlive, procStart, unlockFile, withLock } from "./lock.ts";
import { prepareSlotFolder, removeSlotFolder } from "./pi-slots-folder.ts";
import { liveMarkers, writeMarker } from "./pi-slots.ts";
import { commandEnv, runCommand } from "./run.ts";
import { factoryHome } from "./settings.ts";
import { spawnDetached, stopProcesses } from "./spawn.ts";
import { FactoryError, isBusy, outputTail, writeAtomic } from "./util.ts";

export const PREVIEW_SLOT_STATES = ["starting", "ready", "failed", "idle"] as const;
export type PreviewSlotState = (typeof PREVIEW_SLOT_STATES)[number];
export interface PreviewHolder {
  task: string;
  role: "coder" | "reviewer";
}
export interface PreviewSlotView {
  slot: number;
  url: string;
  state: PreviewSlotState;
  repo: string | null;
  commit: string | null;
  holder: PreviewHolder | null;
}
export interface PreviewsList {
  slots: PreviewSlotView[];
  queued: number;
}
export interface PreviewClaim {
  slot: number;
  url: string;
  commit: string;
  restarted: boolean;
}

interface RunnerProcess {
  pid: number;
  start: string;
  argv: string[];
}

/** `slot.json`: what the slot serves; `holder` holds it only while the hold lock is held. */
interface SlotRecord {
  repo: string | null;
  commit: string | null;
  port: number;
  database: string;
  state: PreviewSlotState;
  holder: PreviewHolder | null;
  runner: RunnerProcess | null;
}

const GB = 1e9;
const LARGE_MACHINE_BYTES = 64 * GB;
const MEDIUM_MACHINE_BYTES = 32 * GB;
const LARGE_POOL_SIZE = 4;
const MEDIUM_POOL_SIZE = 2;
const SMALL_POOL_SIZE = 1;
const DEFAULT_PORT_BASE = 8500;
const PORT_STEP = 10;
/** The owner's dev instance (2999, 8001) and the backend's task previews (8100-8199). */
const isReservedPort = (port: number): boolean => port === 2999 || port === 8001 || (port >= 8100 && port <= 8199);
const READY_TIMEOUT_MS = 5 * 60_000;
const READY_PROBE_TIMEOUT_MS = 1000;
const POLL_MS = 200;
const POOL_LOCK_WAIT_MS = 60_000;

/** The slot this process holds, null when none. */
let heldSlot: number | null = null;

/** The tail of this process's claims: the next claim starts after it. */
let claimsInFlight: Promise<unknown> = Promise.resolve();

/** Pool size: FACTORY_PREVIEW_SLOTS when a positive integer, else 4 at >= 64e9 bytes, 2 at >= 32e9, else 1. */
export function previewPoolSize(env: Record<string, string | undefined>, memoryBytes: number): number {
  const override = env.FACTORY_PREVIEW_SLOTS?.trim() ?? "";
  if (/^\d+$/.test(override) && Number(override) > 0) return Number(override);
  if (memoryBytes >= LARGE_MACHINE_BYTES) return LARGE_POOL_SIZE;
  if (memoryBytes >= MEDIUM_MACHINE_BYTES) return MEDIUM_POOL_SIZE;
  return SMALL_POOL_SIZE;
}

const poolSize = (): number => previewPoolSize(process.env, totalmem());
const poolDir = (): string => join(factoryHome(), "preview-slots");
const waitingDir = (): string => join(poolDir(), "waiting");
const slotDir = (slot: number): string => join(poolDir(), String(slot));
const recordFile = (slot: number): string => join(slotDir(slot), "slot.json");
const holdLock = (slot: number): string => join(slotDir(slot), "hold");
const runnerLog = (slot: number): string => join(slotDir(slot), "runner.log");
const slotFolder = (repo: string, slot: number): string => worktreePath(repo, `preview-slot-${slot}`);
const slotUrl = (slot: number): string => `http://127.0.0.1:${slotPort(slot)}/`;
const slotDatabase = (slot: number): string => `factory_preview_${slot}`;

/** `FACTORY_PREVIEW_PORT_BASE` (default 8500) + 10 * slot; a forbidden port is an error, never shifted. */
function slotPort(slot: number): number {
  const baseText = process.env.FACTORY_PREVIEW_PORT_BASE?.trim() || String(DEFAULT_PORT_BASE);
  if (!/^\d+$/.test(baseText)) throw new FactoryError("invalid", `FACTORY_PREVIEW_PORT_BASE must be a port number, got ${baseText}`);
  const port = Number(baseText) + PORT_STEP * slot;
  if (isReservedPort(port)) throw new FactoryError("invalid", `preview slot ${slot} would use port ${port}, reserved for the dev instance or the backend's previews: change FACTORY_PREVIEW_PORT_BASE`);
  return port;
}

async function readRecord(slot: number): Promise<SlotRecord | null> {
  const text = await readFile(recordFile(slot), "utf8").catch(() => null);
  return text === null ? null : (JSON.parse(text) as SlotRecord);
}

function freshRecord(slot: number): SlotRecord {
  return { repo: null, commit: null, port: slotPort(slot), database: slotDatabase(slot), state: "idle", holder: null, runner: null };
}

const writeRecord = (slot: number, record: SlotRecord): Promise<void> => writeAtomic(recordFile(slot), JSON.stringify(record));

async function isRunnerAlive(runner: RunnerProcess | null): Promise<boolean> {
  return runner !== null && (await procAlive(runner.pid, runner.start));
}

/** Switches a slot to a snapshot commit of `folder`'s working tree for `holder`; queues while every slot is held; throws FactoryError. */
export function claimPreviewSlot(input: { folder: string; holder: PreviewHolder; signal?: AbortSignal }): Promise<PreviewClaim> {
  // One claim at a time per process: overlapping claims would each take a slot and leak the first
  const claim = claimsInFlight.then(() => claimSlot(input));
  claimsInFlight = claim.catch(() => undefined);
  return claim;
}

async function claimSlot(input: { folder: string; holder: PreviewHolder; signal?: AbortSignal }): Promise<PreviewClaim> {
  const { primary } = await primaryCheckout(runCommand, input.folder);
  const repo = resolve(primary);
  const toplevel = await git(runCommand, input.folder, ["rev-parse", "--show-toplevel"]);
  const commit = await snapshotCommit(runCommand, toplevel, "factory preview snapshot");
  const config = (await loadTaskFiles(runCommand, toplevel, commit)).config.preview_slot;
  if (config === undefined) throw new FactoryError("refused", `${repo} has no previews: its factory.yaml has no preview_slot`);
  const slot = heldSlot ?? (await takeSlot(repo, input.holder, input.signal));
  heldSlot = slot;
  try {
    return await switchSlot(slot, repo, commit, config.runner, config.restart_files, input.holder);
  } catch (error) {
    await releasePreviewSlot();
    throw error;
  }
}

/** A free slot, its hold taken, once this process's turn in the queue came; an aborted `signal` ends the wait. */
async function takeSlot(repo: string, holder: PreviewHolder, signal: AbortSignal | undefined): Promise<number> {
  await mkdir(waitingDir(), { recursive: true });
  let marker: string | null = null;
  try {
    for (;;) {
      const queue = await liveMarkers<PreviewHolder>(waitingDir());
      const isOurTurn = queue.length === 0 || queue[0]?.name === marker;
      const slot = isOurTurn ? await withLock(join(poolDir(), "pool.lock"), "the preview pool is busy", POOL_LOCK_WAIT_MS, () => chooseFreeSlot(repo, holder)) : null;
      if (slot !== null) return slot;
      if (signal?.aborted) throw new FactoryError("failed", `the claim of a preview slot by ${holder.role} ${holder.task} was aborted while queued`);
      if (marker === null) marker = await writeMarker(waitingDir(), holder);
      else await Bun.sleep(POLL_MS);
    }
  } finally {
    if (marker !== null) await rm(join(waitingDir(), marker), { force: true });
  }
}

/** Under `pool.lock`: one serving `repo` first, then a never used one, then any free one; null when all are held. */
async function chooseFreeSlot(repo: string, holder: PreviewHolder): Promise<number | null> {
  const slots = Array.from({ length: poolSize() }, (_, index) => index + 1);
  const records = new Map(await Promise.all(slots.map(async (slot) => [slot, await readRecord(slot)] as const)));
  const rank = (slot: number): number => {
    const servedRepo = records.get(slot)?.repo ?? null;
    if (servedRepo === repo) return 0;
    return servedRepo === null ? 1 : 2;
  };
  for (const slot of [...slots].sort((a, b) => rank(a) - rank(b))) {
    if (!(await takeHold(slot))) continue;
    await writeRecord(slot, { ...(records.get(slot) ?? freshRecord(slot)), holder });
    return slot;
  }
  return null;
}

async function takeHold(slot: number): Promise<boolean> {
  await mkdir(slotDir(slot), { recursive: true });
  try {
    await lockFile(holdLock(slot), `preview slot ${slot} is held`);
    return true;
  } catch (error) {
    if (isBusy(error)) return false;
    throw error;
  }
}

/** The held slot at `commit` of `repo`, its runner restarted when needed, once its port answers HTTP. */
async function switchSlot(slot: number, repo: string, commit: string, runnerArgv: string[], restartFiles: string[], holder: PreviewHolder): Promise<PreviewClaim> {
  const record = (await readRecord(slot)) ?? freshRecord(slot);
  const isRestart = await needsRestart(record, repo, commit, runnerArgv, restartFiles);
  if (isRestart) await stopRunner(slot, record.runner);
  if (record.repo !== null && record.repo !== repo) await removeSlotFolder(record.repo, slotFolder(record.repo, slot));
  const folder = slotFolder(repo, slot);
  await prepareSlotFolder(repo, folder, { commit }, { keepIgnored: true });
  const runner = isRestart ? await startRunner(slot, folder, runnerArgv) : record.runner;
  const served: SlotRecord = { ...record, repo, commit, holder, runner, state: isRestart ? "starting" : record.state };
  await writeRecord(slot, served);
  await awaitReady(slot, served);
  return { slot, url: slotUrl(slot), commit, restarted: isRestart };
}

async function needsRestart(record: SlotRecord, repo: string, commit: string, runnerArgv: string[], restartFiles: string[]): Promise<boolean> {
  const isSameRunner = record.repo === repo && JSON.stringify(record.runner?.argv) === JSON.stringify(runnerArgv);
  if (!isSameRunner || !(await isRunnerAlive(record.runner)) || record.commit === null) return true;
  const changedPaths = (await git(runCommand, repo, ["diff", "--name-only", record.commit, commit])).split("\n").filter((path) => path !== "");
  return protectedPaths(changedPaths, restartFiles).length > 0;
}

async function stopRunner(slot: number, runner: RunnerProcess | null): Promise<void> {
  if (runner === null) return;
  await stopProcesses(async () => ((await isRunnerAlive(runner)) ? [runner.pid] : []), `the runner of preview slot ${slot}`);
}

async function startRunner(slot: number, folder: string, argv: string[]): Promise<RunnerProcess> {
  const env = commandEnv(process.env, { PREVIEW_PORT: String(slotPort(slot)), PREVIEW_DB: slotDatabase(slot) });
  const pid = await spawnDetached(argv, env, runnerLog(slot), folder);
  const start = pid === undefined ? null : await procStart(pid);
  if (pid === undefined || start === null) throw new FactoryError("failed", `the runner of preview slot ${slot} did not start: ${outputTail(await readLog(slot))}`);
  return { pid, start, argv };
}

const readLog = (slot: number): Promise<string> => readFile(runnerLog(slot), "utf8").catch(() => "");

/** Waits until the slot's port answers any HTTP response; a runner that exits first or a timeout marks it `failed`. */
async function awaitReady(slot: number, record: SlotRecord): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    if (await answersHttp(slotUrl(slot))) {
      await writeRecord(slot, { ...record, state: "ready" });
      return;
    }
    const isDead = !(await isRunnerAlive(record.runner));
    if (isDead || Date.now() > deadline) {
      await writeRecord(slot, { ...record, state: "failed" });
      const reason = isDead ? "exited" : `did not answer HTTP within ${READY_TIMEOUT_MS / 60_000} minutes`;
      throw new FactoryError("failed", `the runner of preview slot ${slot} ${reason}: ${outputTail(await readLog(slot))}`);
    }
    await Bun.sleep(POLL_MS);
  }
}

async function answersHttp(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(READY_PROBE_TIMEOUT_MS) });
    return true;
  } catch {
    // Not listening yet
    return false;
  }
}

/** Releases the slot this process holds (its runner keeps serving); false when it holds none. */
export async function releasePreviewSlot(): Promise<boolean> {
  const slot = heldSlot;
  if (slot === null) return false;
  heldSlot = null;
  const record = await readRecord(slot);
  try {
    if (record !== null) await writeRecord(slot, { ...record, holder: null });
  } finally {
    await unlockFile(holdLock(slot));
  }
  return true;
}

/** The pool as `previews.list` answers it (contract preview-slots section 4); read-only, no lock. */
export async function listPreviewSlots(): Promise<PreviewsList> {
  const slotNumbers = Array.from({ length: poolSize() }, (_, index) => index + 1);
  const slots = await Promise.all(slotNumbers.map(slotView));
  const queued = (await liveMarkers<PreviewHolder>(waitingDir())).length;
  return { slots, queued };
}

async function slotView(slot: number): Promise<PreviewSlotView> {
  const record = await readRecord(slot);
  const isHeld = await lockHeld(holdLock(slot));
  const view = { slot, url: slotUrl(slot), repo: record?.repo ?? null, commit: record?.commit ?? null, holder: isHeld ? (record?.holder ?? null) : null };
  if (record === null) return { ...view, state: "idle" };
  if (record.state === "failed") return { ...view, state: "failed" };
  return { ...view, state: (await isRunnerAlive(record.runner)) ? record.state : "idle" };
}
