/**
 * The core's scout actions (`scouts.*`) over `scouts.ts`.
 * - `scouts.start`: the caller is the owner of the pi-slot whose folder holds `cwd` (a task, wave or plan), else the task whose
 *   worktree holds it, else the calling session. Its store is the repository's map (`repoStoreName`), its `writes` the map paths it may write
 * - A caller joins a queued or running scout of the same map on the same concern instead of starting one, whatever its plan
 * - The scout runs on its role's model: the wave's settings, else the repository's; the supervisor may pick mini or small (`scoutTier`)
 */
import { realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { mapListing, mapPath, readMap, repoStoreName } from "repo-map";
import { byId, nonEmpty, primaryOf, repoPath, stringsParam, type Handler } from "./core-shared.ts";
import type { RunnerEnv } from "./launch.ts";
import { lookPiSlots } from "./pi-slots.ts";
import type { AgentLaunch } from "./state.ts";
import { git, snapshotCommit } from "./git.ts";
import { lockHeld } from "./lock.ts";
import { runCommand } from "./run.ts";
import { cancelScouts, readScout, scoutDirs, scoutLockPath, scoutSnapshotRef, FINAL_SCOUT_STATES, SCOUT_ID_ENV, scoutView, startScout, type ScoutCaller, type ScoutCallerKind, type ScoutView } from "./scouts.ts";
import { loadSettings, resolveSettings, roleTier, type Tier } from "./settings.ts";
import { readTask } from "./tasks.ts";
import { errorText, FactoryError } from "./util.ts";
import { readWave, type WaveFile } from "./waves.ts";

export { cancelScouts };

const SCOUT_WAIT_MS = 15 * 60_000;
const WAIT_POLL_MS = 200;

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function inside(dir: string, root: string): boolean {
  const real = realPath(root);
  return dir === real || dir.startsWith(real + sep);
}

async function waveOrUndefined(id: string): Promise<WaveFile | undefined> {
  return readWave(id).catch((error: unknown) => {
    if (error instanceof FactoryError && error.code === "not_found") return undefined;
    throw error;
  });
}

/** The caller of a scout started in `dir`, the store of its plan and the wave whose models it runs on. */
async function callerOf(dir: string, origin: string | undefined): Promise<{ caller: ScoutCaller; plan: string | null; wave: string | null }> {
  const owner = (await lookPiSlots()).slots.find(({ slot }) => inside(dir, slot.dir))?.owner;
  if (owner?.kind === "wave") {
    const wave = await waveOrUndefined(owner.id);
    return { caller: { kind: "wave", id: owner.id }, plan: wave?.declaration.plan ?? null, wave: owner.id };
  }
  if (owner?.kind === "plan") return { caller: { kind: "plan", id: owner.id }, plan: owner.id, wave: null };
  const task = owner?.kind === "task" ? await readTask(owner.id) : undefined;
  if (task) return { caller: { kind: "task", id: task.id }, plan: task.plan, wave: task.wave };
  return { caller: { kind: "session", id: origin ?? null }, plan: null, wave: null };
}

/** The tiers the supervisor may pick for its scouts. */
export const SUPERVISOR_SCOUT_TIERS = ["mini", "small"] as const satisfies readonly Tier[];

// DECISION GATE: Scout tier: the supervisor (a session caller) picks mini or small; a factory agent's scout picks none and runs on the `scout` role's tier
/** The tier `tier` a scout of a `caller` runs on; undefined: the `scout` role's. */
export function scoutTier(caller: ScoutCallerKind, tier: unknown): Tier | undefined {
  if (tier === undefined) return undefined;
  if (caller !== "session") throw new FactoryError("refused", `a ${caller}'s scout runs on the scout role's tier: only the supervisor picks a scout's tier`);
  if (!SUPERVISOR_SCOUT_TIERS.includes(tier as never)) throw new FactoryError("invalid", `scouts.start: tier must be one of ${SUPERVISOR_SCOUT_TIERS.join(", ")}`);
  return tier as Tier;
}

async function scoutAgent(repo: string, waveId: string | null, tier: Tier | undefined): Promise<AgentLaunch> {
  const wave = waveId === null ? undefined : await waveOrUndefined(waveId);
  const settings = resolveSettings([wave?.declaration.overrides ?? (await loadSettings(repo))]);
  // DECISION GATE: Scout model: factory, the supervisor's tier, else the calling wave's overrides, else the repo's `scout` role tier
  const launchTier = tier ?? roleTier(settings, "scout");
  return { tier: launchTier, model: settings.models[launchTier], thinking: null };
}

/** Waits until the scout in `dir` ended or was interrupted, 15 minutes at the latest. */
export async function waitForScout(dir: string, signal?: AbortSignal): Promise<{ scout: ScoutView; timedOut: boolean }> {
  const deadline = Date.now() + SCOUT_WAIT_MS;
  for (;;) {
    const scout = await scoutView(dir);
    if (FINAL_SCOUT_STATES.includes(scout.state) || scout.interrupted || signal?.aborted) return { scout, timedOut: false };
    if (Date.now() >= deadline) return { scout, timedOut: true };
    await Bun.sleep(WAIT_POLL_MS);
  }
}

/** A concern compared as scouts are joined: trimmed, whitespace runs as one space, case ignored. */
const concernKey = (concern: string) => concern.trim().replace(/\s+/g, " ").toLowerCase();

/** The dir of a queued or running scout of the map `mapStore` on the same concern, null without one. */
async function runningScoutOn(mapStore: string, concern: string): Promise<string | null> {
  const key = concernKey(concern);
  for (const dir of await scoutDirs()) {
    const scout = await readScout(dir).catch(() => undefined);
    if (scout === undefined || scout.declaration.mapStore !== mapStore || concernKey(scout.declaration.concern) !== key) continue;
    const isActiveState = scout.fold.state === "queued" || scout.fold.state === "running";
    if (isActiveState && (await lockHeld(scoutLockPath(dir)))) return dir;
  }
  return null;
}

/** `writes` as map paths; `invalid` with the rule and the map's listing when missing or refused. */
async function requireWrites(writes: unknown, store: string, dir: string): Promise<string[]> {
  const paths = stringsParam("scouts.start", "writes", writes) ?? [];
  let problem = "scouts.start needs writes";
  if (paths.length > 0) {
    try {
      return paths.map(mapPath);
    } catch (error) {
      problem = errorText(error);
    }
  }
  const listing = mapListing(await readMap(store, dir)) || "(the map has no files yet)";
  throw new FactoryError(
    "invalid",
    `${problem}. writes: the map paths the scout may write, one or more map/<area>/<subject>: the file on the subject when one exists, else a new one. The map's files:\n${listing}`,
  );
}

/** `tier`: the supervisor's pick (`scoutTier`); absent: the `scout` role's. */
export type ScoutRequest = { caller: ScoutCaller; plan: string | null; wave: string | null; dir: string; concern: string; questions: string[]; writes: string[]; tier?: Tier };

/** The scout for `request`: the one of its repository's map working on the concern (joined), else a new one. `dir`: the scout's directory. */
export async function sendScout(request: ScoutRequest, env?: RunnerEnv): Promise<{ dir: string; joined: boolean }> {
  const repo = await primaryOf(request.dir, undefined);
  const mapStore = await repoStoreName(repo);
  const joinedDir = await runningScoutOn(mapStore, request.concern);
  if (joinedDir !== null) return { dir: joinedDir, joined: true };
  const writes = request.writes.map(mapPath);
  const commit = await git(runCommand, request.dir, ["rev-parse", "HEAD"]).catch(() => {
    throw new FactoryError("refused", `${request.dir} has no commit to stamp the map's facts with`);
  });
  const { caller, plan, wave, dir, concern, questions } = request;
  const agent = await scoutAgent(repo, wave, request.tier);
  const declaration = { id: crypto.randomUUID(), caller, repo, cwd: dir, concern, questions, mapStore, plan, writes, commit, agent, createdAt: new Date().toISOString() };
  // The toplevel, not `dir`: snapshotTree stages `.` relative to its root, so a subdir would miss files.
  const toplevel = await git(runCommand, dir, ["rev-parse", "--show-toplevel"]);
  const snapshot = await snapshotCommit(runCommand, toplevel, `chore: the folder of scout ${declaration.id}`);
  const ref = scoutSnapshotRef(declaration.id);
  await git(runCommand, repo, ["update-ref", ref, snapshot]);
  try {
    return { dir: await startScout(declaration, env), joined: false };
  } catch (error) {
    await git(runCommand, repo, ["update-ref", "-d", ref]);
    throw new FactoryError("failed", `the scout did not start (${errorText(error)})`);
  }
}

/** The folder of the scout whose id is `id` or starts with it. */
export async function scoutDirOf(id: unknown): Promise<string> {
  return byId(await scoutDirs(), (dir) => dir.split("/").at(-1) ?? "", id, "scout");
}

export const SCOUT_HANDLERS = {
  "scouts.start": async (params, { cwd, env, origin, signal }) => {
    if (process.env[SCOUT_ID_ENV] !== undefined) throw new FactoryError("refused", "a scout starts no scout");
    const concern = nonEmpty(params.concern)?.trim();
    if (concern === undefined) throw new FactoryError("invalid", "scouts.start needs a concern that is not empty");
    const questions = stringsParam("scouts.start", "questions", params.questions) ?? [];
    const dir = realPath(params.repo === undefined ? (cwd ?? process.cwd()) : repoPath(params.repo as string, cwd));
    const writes = await requireWrites(params.writes, await repoStoreName(dir), dir);
    const { caller, plan, wave } = await callerOf(dir, origin);
    const tier = scoutTier(caller.kind, params.tier);
    const sent = await sendScout({ caller, plan, wave, dir, concern, questions, writes, tier }, env);
    if (params.wait !== true) return { scout: await scoutView(sent.dir), timedOut: false, joined: sent.joined };
    return { ...(await waitForScout(sent.dir, signal)), joined: sent.joined };
  },

  "scouts.get": async (params) => ({ scout: await scoutView(await scoutDirOf(params.id)) }),
} satisfies Record<string, Handler>;
