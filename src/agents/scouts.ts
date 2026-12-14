/**
 * Scouts: read-only explorers of a caller's working directory that write its repository's map (`repo-map` package) and report.
 * - A scout is a directory `scouts/<caller key>/<id>/` under the factory home; grouping by caller (a task, a wave or a
 *   session, or a plan) keeps a task's cost sum to its own scouts' files
 * - `scout.jsonl` holds one item, its declaration and state; a state edit is based on the item just read and a final
 *   state is never edited, so a runner's late `done` never undoes a cancel
 * - Its usage is its session file's (found from its caller's agent records, read by `metrics.ts`): it holds a killed scout's calls too
 * - A scout is a detached job (`base/job.ts`, `scoutJob`) whose id is its directory: the job module holds and reads
 *   its runner's pid lock `<dir>/lock`, taken before the declaration exists, so a scout without a live holder is not starting
 * - `sendScout` takes its caller, plan, primary checkout and wave overrides from its caller (the scouts namespace finds
 *   them from pi-slots, task and wave records). Its store is the repository's map (`repoStoreName`), its `writes` the
 *   directories whose overview it may write; its file notes are not limited
 * - The declaration keeps no wave: the runner reads a task caller's wave from its task record for the scout's run facts
 * - A caller joins a queued or running scout of the same map on the same concern instead of starting one, whatever its plan
 * - The scout runs on its role's model: the wave's settings, else the repository's; the supervisor may pick mini or small (`scoutTier`)
 * - Imports only Bun, `node:` and plain plugin modules
 */
import { realpathSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { repoStoreName } from "repo-map";
import { git, snapshotCommit } from "../base/git.ts";
import { readJob, startJob, stopJob, type JobKind } from "../base/job.ts";
import { choice, line, lines, Log, record, StaleEdit, text, type Item } from "memory-store";
import { type AgentLaunch, FINAL_SCOUT_STATES, type ScoutState, THINKING_LEVELS, type Tier, TIERS, type Usage, type WaveOverrides } from "../answers.ts";
import { ROLES } from "./agent-roles.ts";
import { callerKey, latestSessionFile, readAgentRecords, type AgentCaller } from "./agent-runs.ts";
import { runCommand } from "../base/run.ts";
import { factoryHome, loadSettings, resolveSettings, roleTier } from "../base/settings.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { sessionUsage } from "./metrics.ts";
import { byId, errorText, FactoryError, ifMissing, jsonLines } from "../base/util.ts";

export const SCOUT_LIMIT = 4;

/** `path` as repo-map's DirectoryPath: no leading `./`, no trailing `/`; `.` is the root (""). */
export function directoryPath(path: string): string {
  const directory = path.trim().replace(/^(\.\/)+/, "").replace(/\/+$/, "");
  return directory === "." ? "" : directory;
}

// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory.
export const SCOUT_RUNNER_PATH = join(import.meta.dirname, "scout-runner.ts");
/** Set on a scout's runner and child: a scout starts no scout. */
export const SCOUT_ID_ENV = "FACTORY_SCOUT_ID";
/** The scout child's environment: its directory, its map's store and the commit it stamps facts with. */
export const SCOUT_DIR_ENV = "FACTORY_SCOUT_DIR";
export const SCOUT_MAP_STORE_ENV = ROLES.scout.planValue;
export const SCOUT_COMMIT_ENV = "FACTORY_SCOUT_COMMIT";

/** The ref that keeps a scout's snapshot of its caller's folder alive while the scout runs. */
export function scoutSnapshotRef(id: string): string {
  return `refs/factory/scouts/${id}`;
}


/** How long a scout's report may be; each has its budget text (`SCOUT_REPORT_BUDGETS`). */
export const SCOUT_LENGTHS = ["brief", "normal", "full"] as const;
export type ScoutLength = (typeof SCOUT_LENGTHS)[number];

export interface ScoutDeclaration {
  id: string;
  caller: AgentCaller;
  /** The primary checkout of `cwd`. */
  repo: string;
  /** Where the scout explores: the caller's working directory. */
  cwd: string;
  concern: string;
  questions: string[];
  /** The map's store of `repo` (`repoStoreName`): the scout reads and writes it. */
  mapStore: string;
  /** The caller's plan store, null for a caller without a plan. */
  plan: string | null;
  /** The directories (`directoryPath`) whose overview it may write; scouts stored before hold map paths. */
  writes: string[];
  length: ScoutLength;
  /** `HEAD` of `cwd` when the scout started: the tree its map tools read pages at and check writes against. */
  commit: string;
  agent: AgentLaunch;
  createdAt: string;
}

/** A scout as clients see it. `running`: its runner lives. `interrupted`: not final, its runner gone. */
export interface ScoutView extends Omit<ScoutDeclaration, "cwd"> {
  state: ScoutState;
  error: string | null;
  running: boolean;
  interrupted: boolean;
  usage: Usage | null;
  runningSince: string | null;
  endedAt: string | null;
  /** The report, null before the scout is done. */
  report: string | null;
  reportPath: string | null;
  /** The directories whose overview it wrote so far, in order, each once. */
  written: string[];
  /** Its `contexts.get` handle. */
  contextHandle: string;
}

export function scoutsDir(): string {
  return join(factoryHome(), "scouts");
}

export function scoutDir(caller: AgentCaller, id: string): string {
  return join(scoutsDir(), callerKey(caller), id);
}

/** The scout runner's pid lock. */
export function scoutLockPath(dir: string): string {
  return join(dir, "lock");
}

async function listNames(dir: string): Promise<string[]> {
  return (await ifMissing(readdir(dir), [])).sort();
}

export async function scoutDirs(caller?: AgentCaller): Promise<string[]> {
  const keys = caller === undefined ? await listNames(scoutsDir()) : [callerKey(caller)];
  const dirs: string[] = [];
  for (const key of keys) {
    for (const name of await listNames(join(scoutsDir(), key))) if (!name.includes(".")) dirs.push(join(scoutsDir(), key, name));
  }
  return dirs;
}

const fixed = { editable: false } as const;
const nullableLine = { editable: false, nullable: true } as const;

const scout = record("scout", {
  describe: "A scout: its declaration and state",
  fields: {
    caller_kind: choice(["task", "wave", "session", "plan"] as const, fixed),
    caller_id: line(nullableLine),
    repo: line(fixed),
    cwd: line(fixed),
    map_store: line(fixed),
    commit: line(fixed),
    created_at: line(fixed),
    plan: line(nullableLine),
    tier: choice(TIERS, fixed),
    model: line(fixed),
    thinking: choice(THINKING_LEVELS, nullableLine),
    concern: text(fixed),
    questions: lines(fixed),
    writes: lines(fixed),
    length: choice(SCOUT_LENGTHS, { editable: false, initial: "normal" }),
    state: choice(["queued", "running", "done", "failed", "cancelled"] as const, fixed),
    error: text(nullableLine),
    running_since: line(nullableLine),
    ended_at: line(nullableLine),
  },
});

export function scoutLog(dir: string): Log<typeof scout.fields> {
  return new Log(scout, join(dir, "scout.jsonl"), {});
}

/** Who writes: the scout's runner and child carry its id, everyone else is the factory. */
function writer(): string {
  return process.env[SCOUT_ID_ENV] ? "scout" : "factory";
}

async function readScoutItem(dir: string): Promise<Item<typeof scout.fields>> {
  const [item] = await scoutLog(dir).state();
  if (item === undefined) throw new FactoryError("not_found", `no scout in ${dir}`);
  return item;
}

export async function writeScoutDeclaration(dir: string, declaration: ScoutDeclaration): Promise<void> {
  await mkdir(dir, { recursive: true });
  const log = scoutLog(dir);
  if ((await log.state()).length > 0) throw new FactoryError("invalid", `scout ${declaration.id} exists in ${dir}`);
  const { caller, createdAt, questions, agent, mapStore, id: _id, ...rest } = declaration;
  const oneLineQuestions = questions.map((question) => question.replace(/\s*\n\s*/g, " "));
  await log.add({ ...rest, map_store: mapStore, caller_kind: caller.kind, caller_id: caller.id, tier: agent.tier, model: agent.model, thinking: agent.thinking, created_at: createdAt, questions: oneLineQuestions, state: "queued" }, writer());
}

function scoutDeclaration(dir: string, item: Item<typeof scout.fields>): ScoutDeclaration {
  return {
    id: basename(dir),
    caller: { kind: item.caller_kind, id: item.caller_id },
    repo: item.repo,
    cwd: item.cwd,
    concern: item.concern,
    questions: item.questions,
    mapStore: item.map_store,
    plan: item.plan,
    writes: item.writes,
    length: item.length,
    commit: item.commit,
    agent: { tier: item.tier, model: item.model, thinking: item.thinking },
    createdAt: item.created_at,
  };
}

/** Sets the scout's state unless it is final already; a stale read is read again. */
export async function recordScoutState(dir: string, state: ScoutState, error?: string): Promise<void> {
  const log = scoutLog(dir);
  for (;;) {
    const item = await readScoutItem(dir);
    if (FINAL_SCOUT_STATES.includes(item.state)) return;
    const now = new Date().toISOString();
    const isFirstRunning = state === "running" && item.running_since === null;
    const changes = {
      state,
      error: error ?? null,
      ...(isFirstRunning ? { running_since: now } : {}),
      ...(FINAL_SCOUT_STATES.includes(state) ? { ended_at: now } : {}),
    };
    try {
      await log.edit(item.id, changes, writer(), item.seq);
      return;
    } catch (caught) {
      if (!(caught instanceof StaleEdit)) throw caught;
    }
  }
}

export interface ScoutFold {
  state: ScoutState;
  error: string | null;
  /** When it began running, null before. */
  runningSince: string | null;
  /** When it reached its final state, null before. */
  endedAt: string | null;
}

type Scout = { declaration: ScoutDeclaration; fold: ScoutFold };

export async function readScout(dir: string): Promise<Scout> {
  const item = await readScoutItem(dir);
  const fold = { state: item.state, error: item.error, runningSince: item.running_since, endedAt: item.ended_at };
  return { declaration: scoutDeclaration(dir, item), fold };
}

/** Scouts as detached jobs: the id is the scout's directory; the job ends with a final scout state. */
export const scoutJob: JobKind<Scout> = {
  name: "scout",
  runner: SCOUT_RUNNER_PATH,
  files: (dir) => ({ lock: scoutLockPath(dir), log: join(dir, "runner.log") }),
  ids: (origin) => scoutDirs(origin === undefined ? undefined : { kind: "session", id: origin }),
  read: readScout,
  ended: (scout) => FINAL_SCOUT_STATES.includes(scout.fold.state),
  origin: ({ declaration }) => (declaration.caller.kind === "session" ? declaration.caller.id : null),
};

const written = record("written", {
  describe: "A map entry the scout wrote: an overview (path: its directory) or a file note (path: the file)",
  fields: { path: line({ editable: false }) },
});

/** The log of the scout's map writes, one item per accepted overview or note and per confirmed note path. */
export function writtenLog(dir: string): Log<typeof written.fields> {
  return new Log(written, join(dir, "written.jsonl"), {});
}

/** The directories and files the scout wrote, in add order, each once. */
async function writtenPaths(dir: string): Promise<string[]> {
  const items = await writtenLog(dir).state();
  return [...new Set(items.map((item) => item.path))];
}

/** The file of the scout's latest session, from its caller's agent records; null before it started one. */
export async function scoutSessionPath(declaration: Pick<ScoutDeclaration, "id" | "caller">): Promise<string | null> {
  return latestSessionFile(await readAgentRecords(declaration.caller), `scout:${declaration.id}`);
}

/** The unrounded usage of the scout, null before it started a session. */
async function readScoutUsage(declaration: Pick<ScoutDeclaration, "id" | "caller">): Promise<Usage | null> {
  const path = await scoutSessionPath(declaration);
  return path === null ? null : sessionUsage(jsonLines(await ifMissing(readFile(path, "utf8"), "")));
}

/** The scout's view; `usage.cost` in dollars, unrounded. */
export async function scoutView(dir: string): Promise<ScoutView> {
  const { record, state } = await readJob(scoutJob, dir);
  const { declaration, fold } = record;
  const { cwd: _cwd, ...rest } = declaration;
  const reportPath = join(dir, "report.md");
  const report = fold.state === "done" ? await readFile(reportPath, "utf8").catch(() => null) : null;
  const usage = await readScoutUsage(declaration);
  return {
    ...rest,
    state: fold.state,
    error: fold.error,
    running: state === "running",
    interrupted: state === "interrupted",
    usage,
    runningSince: fold.runningSince,
    endedAt: fold.endedAt,
    report,
    reportPath: report === null ? null : reportPath,
    written: await writtenPaths(dir),
    contextHandle: `scout:${declaration.id}`,
  };
}

/** How many of `caller`'s scouts run now: state `running` with a live runner. */
export async function runningScouts(caller: AgentCaller): Promise<number> {
  let count = 0;
  for (const dir of await scoutDirs(caller)) {
    const job = await readJob(scoutJob, dir).catch(() => undefined);
    if (job?.state === "running" && job.record.fold.state === "running") count += 1;
  }
  return count;
}

/** Cancels the scout in `dir` unless it ended: state `cancelled`, then its runner (and the child) stopped. */
export async function cancelScout(dir: string): Promise<void> {
  const { fold } = await readScout(dir);
  if (FINAL_SCOUT_STATES.includes(fold.state)) return;
  await recordScoutState(dir, "cancelled");
  await stopJob(scoutJob, dir);
}

/** Cancels every scout of `caller` that has not ended (a cancelled task or wave). */
export async function cancelScouts(caller: AgentCaller): Promise<void> {
  for (const dir of await scoutDirs(caller)) await cancelScout(dir).catch(() => undefined);
}

/** Writes the scout's record (`queued`) under its lock and starts its runner; a runner that does not start records `failed`. Resolves with its directory. */
export async function startScout(declaration: ScoutDeclaration, env: RunnerEnv = process.env): Promise<string> {
  const dir = scoutDir(declaration.caller, declaration.id);
  await startJob(scoutJob, dir, {
    env: { ...env, [SCOUT_ID_ENV]: declaration.id },
    cwd: import.meta.dirname,
    declare: () => writeScoutDeclaration(dir, declaration),
    discard: () => recordScoutState(dir, "failed", "its runner did not start"),
  });
  return dir;
}

/** A scout started for a plan, whoever started it. */
export type PlanScout = { id: string; caller: AgentCaller; concern: string; questions: string[]; state: ScoutState | "interrupted"; written: string[]; reportPath: string | null };

/** Every scout of `plan` (its store), oldest first. */
export async function planScouts(plan: string): Promise<PlanScout[]> {
  const views = await Promise.all((await scoutDirs()).map((dir) => scoutView(dir)));
  const ofStore = views.filter((scout) => scout.plan === plan).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return ofStore.map(({ id, caller, concern, questions, state, interrupted, written, reportPath }) => ({
    id,
    caller,
    concern,
    questions,
    state: interrupted ? "interrupted" : state,
    written,
    reportPath,
  }));
}

/** `scout <id> reported`, or how else it ended. */
const SCOUT_WAIT_MS = 15 * 60_000;
const WAIT_POLL_MS = 200;

/** `path` with its symlinks resolved; as given (absolute) when it does not exist. */
export function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** The tiers the supervisor may pick for its scouts. */
export const SUPERVISOR_SCOUT_TIERS = ["mini", "small"] as const satisfies readonly Tier[];

// DECISION GATE: Scout tier: the supervisor (a session caller) picks mini or small; a factory agent's scout picks none and runs on the `scout` role's tier
/** The tier `tier` a scout of a `caller` runs on; undefined: the `scout` role's. */
export function scoutTier(caller: AgentCaller["kind"], tier: unknown): Tier | undefined {
  if (tier === undefined) return undefined;
  if (caller !== "session") throw new FactoryError("refused", `a ${caller}'s scout runs on the scout role's tier: only the supervisor picks a scout's tier`);
  if (!SUPERVISOR_SCOUT_TIERS.includes(tier as never)) throw new FactoryError("invalid", `scouts.start: tier must be one of ${SUPERVISOR_SCOUT_TIERS.join(", ")}`);
  return tier as Tier;
}

async function scoutAgent(repo: string, waveOverrides: WaveOverrides | null, tier: Tier | undefined): Promise<AgentLaunch> {
  const settings = resolveSettings([waveOverrides ?? (await loadSettings(repo))]);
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
    const job = await readJob(scoutJob, dir).catch(() => undefined);
    if (job === undefined || job.state !== "running") continue;
    const { declaration } = job.record;
    if (declaration.mapStore === mapStore && concernKey(declaration.concern) === key) return dir;
  }
  return null;
}

/**
 * `repo`: the primary checkout of `dir`. `waveOverrides`: the settings of the wave whose models it runs on, null: the repository's.
 * `tier`: the supervisor's pick (`scoutTier`); absent: the `scout` role's. `writes`: directories, as given. `length`: default normal.
 */
export type ScoutRequest = {
  caller: AgentCaller;
  plan: string | null;
  repo: string;
  waveOverrides: WaveOverrides | null;
  dir: string;
  concern: string;
  questions: string[];
  writes: string[];
  length?: ScoutLength;
  tier?: Tier;
};

/** The scout for `request`: the one of its repository's map working on the concern (joined), else a new one. `dir`: the scout's directory. */
export async function sendScout(request: ScoutRequest, env?: RunnerEnv): Promise<{ dir: string; joined: boolean }> {
  const { repo } = request;
  const mapStore = await repoStoreName(repo);
  const joinedDir = await runningScoutOn(mapStore, request.concern);
  if (joinedDir !== null) return { dir: joinedDir, joined: true };
  const writes = request.writes.map(directoryPath);
  const commit = await git(runCommand, request.dir, ["rev-parse", "HEAD"]).catch(() => {
    throw new FactoryError("refused", `${request.dir} has no commit to stamp the map's facts with`);
  });
  const { caller, plan, dir, concern, questions, length = "normal" } = request;
  const agent = await scoutAgent(repo, request.waveOverrides, request.tier);
  const declaration = { id: crypto.randomUUID(), caller, repo, cwd: dir, concern, questions, mapStore, plan, writes, length, commit, agent, createdAt: new Date().toISOString() };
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
export async function scoutDirOf(id: string): Promise<string> {
  return byId(await scoutDirs(), (dir) => dir.split("/").at(-1) ?? "", id, "scout");
}
