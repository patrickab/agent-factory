/**
 * The core's scout actions (`scouts.*`) over `scouts.ts`.
 * - `scouts.start`: the caller is the orchestrator's wave or the planner's plan (by env), else the task whose worktree holds `cwd`, else the wave whose review worktree holds it,
 *   else the calling session. The store is the caller's `plan`, else the `store` param
 * - A caller with a plan joins a queued or running scout of the plan on the same concern instead of starting one
 * - The scout runs on its role's model: the wave's settings, else the repository's
 */
import { realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { ORCHESTRATOR_PLAN_ENV, ORCHESTRATOR_WAVE_ENV } from "./orchestrator.ts";
import { PLANNER_PLAN_ENV } from "./planner.ts";
import { ls, memoryStoreOnPath } from "./store.ts";
import { byId, nonEmpty, primaryOf, repoPath, stringsParam, type Handler } from "./core-shared.ts";
import type { RunnerEnv } from "./launch.ts";
import { waveReviewWorktree } from "./core-waves.ts";
import { git } from "./git.ts";
import { runCommand } from "./run.ts";
import { cancelScouts, planScouts, scoutDir, scoutDirs, FINAL_SCOUT_STATES, SCOUT_ID_ENV, scoutView, startScout, type ScoutCaller, type ScoutView } from "./scouts.ts";
import { loadSettings, resolveSettings, roleModel } from "./settings.ts";
import { listTasks } from "./tasks.ts";
import { errorText, FactoryError } from "./util.ts";
import { listWaves } from "./waves.ts";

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

/** The caller of a scout started in `dir`, the store of its plan and the wave whose models it runs on. */
async function callerOf(dir: string, origin: string | undefined): Promise<{ caller: ScoutCaller; plan: string | null; wave: string | null }> {
  // The orchestrator works in its own directory: its scouts are the wave's it orchestrates.
  const orchestratedWave = process.env[ORCHESTRATOR_WAVE_ENV];
  if (orchestratedWave !== undefined) return { caller: { kind: "wave", id: orchestratedWave }, plan: process.env[ORCHESTRATOR_PLAN_ENV] ?? null, wave: orchestratedWave };
  const plannedStore = process.env[PLANNER_PLAN_ENV];
  if (plannedStore !== undefined) return { caller: { kind: "plan", id: plannedStore }, plan: plannedStore, wave: null };
  const task = (await listTasks()).find((record) => inside(dir, record.worktree));
  if (task) return { caller: { kind: "task", id: task.id }, plan: task.plan, wave: task.wave };
  const wave = (await listWaves()).find((file) => inside(dir, waveReviewWorktree(file.declaration)));
  if (wave) return { caller: { kind: "wave", id: wave.declaration.id }, plan: wave.declaration.plan, wave: wave.declaration.id };
  return { caller: { kind: "session", id: origin ?? null }, plan: null, wave: null };
}

async function scoutModel(repo: string, waveId: string | null): Promise<string> {
  const wave = waveId === null ? undefined : (await listWaves()).find((file) => file.declaration.id === waveId);
  return roleModel(resolveSettings([wave?.declaration.overrides ?? (await loadSettings(repo))], ""), "scout");
}

async function requireStore(store: string, cwd: string): Promise<void> {
  if (!memoryStoreOnPath()) throw new FactoryError("failed", "memory-store could not run: a scout needs it on PATH");
  if ((await ls(store, undefined, cwd)) === null) throw new FactoryError("refused", `memory store ${store} does not exist: a scout writes the map of an existing store`);
}

async function waitForScout(dir: string, signal: AbortSignal | undefined): Promise<{ scout: ScoutView; timedOut: boolean }> {
  const deadline = Date.now() + SCOUT_WAIT_MS;
  for (;;) {
    const scout = await scoutView(dir);
    if (FINAL_SCOUT_STATES.includes(scout.state) || scout.interrupted || signal?.aborted) return { scout, timedOut: false };
    if (Date.now() >= deadline) return { scout, timedOut: true };
    await Bun.sleep(WAIT_POLL_MS);
  }
}

/** A concern compared as the plan's scouts are joined: trimmed, whitespace runs as one space, case ignored. */
const concernKey = (concern: string) => concern.trim().replace(/\s+/g, " ").toLowerCase();

/** The dir of a queued or running scout of `store` on the same concern, null without one. */
async function runningScoutOn(store: string, concern: string): Promise<string | null> {
  const key = concernKey(concern);
  const scout = (await planScouts(store)).find((planScout) => (planScout.state === "queued" || planScout.state === "running") && concernKey(planScout.concern) === key);
  return scout === undefined ? null : scoutDir(scout.caller, scout.id);
}

async function scoutDirOf(id: unknown): Promise<string> {
  return byId(await scoutDirs(), (dir) => dir.split("/").at(-1) ?? "", id, "scout");
}

export const SCOUT_HANDLERS = {
  "scouts.start": async (params, { cwd, env, origin, signal }) => {
    if (process.env[SCOUT_ID_ENV] !== undefined) throw new FactoryError("refused", "a scout starts no scout");
    const concern = nonEmpty(params.concern)?.trim();
    if (concern === undefined) throw new FactoryError("invalid", "scouts.start needs a concern that is not empty");
    const questions = stringsParam("scouts.start", "questions", params.questions) ?? [];
    if (params.store !== undefined && nonEmpty(params.store) === undefined) throw new FactoryError("invalid", "scouts.start: store must not be empty");
    const dir = realPath(params.repo === undefined ? (cwd ?? process.cwd()) : repoPath(params.repo as string, cwd));
    const repo = await primaryOf(dir, undefined);
    const { caller, plan, wave } = await callerOf(dir, origin);
    const store = plan ?? (params.store as string | undefined)?.trim();
    if (store === undefined) {
      throw new FactoryError("refused", `a scout needs a memory store: ${caller.kind === "session" ? "pass store" : `the ${caller.kind} has no plan, pass store`}`);
    }
    const joinedDir = plan === null ? null : await runningScoutOn(store, concern);
    const joined = joinedDir !== null;
    const scoutDir = joinedDir ?? (await startOwnScout({ caller, repo, dir, concern, questions, store, wave }, env));
    if (params.wait !== true) return { scout: await scoutView(scoutDir), timedOut: false, joined };
    return { ...(await waitForScout(scoutDir, signal)), joined };
  },

  "scouts.get": async (params) => ({ scout: await scoutView(await scoutDirOf(params.id)) }),
} satisfies Record<string, Handler>;

/** Starts a scout of the caller's own and answers its directory. */
async function startOwnScout(
  { caller, repo, dir, concern, questions, store, wave }: { caller: ScoutCaller; repo: string; dir: string; concern: string; questions: string[]; store: string; wave: string | null },
  env: RunnerEnv | undefined,
): Promise<string> {
  await requireStore(store, dir);
  const commit = await git(runCommand, dir, ["rev-parse", "HEAD"]).catch(() => {
    throw new FactoryError("refused", `${dir} has no commit to stamp the map's facts with`);
  });
  const declaration = { id: crypto.randomUUID(), caller, repo, cwd: dir, concern, questions, store, commit, model: await scoutModel(repo, wave), createdAt: new Date().toISOString() };
  try {
    return await startScout(declaration, env);
  } catch (error) {
    throw new FactoryError("failed", `the scout did not start (${errorText(error)})`);
  }
}
