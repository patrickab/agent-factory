/**
 * What follows a landing once a target branch fast-forwarded: a plan's landing (`plans.finish`) and a lone task's merge
 * (`ops.ts`), never a merge into a wave's or plan's branch.
 * - `pushLanded`: the push of the target to its upstream (unless `push: false`), at once, so its outcome is recorded
 * - `pushPlanBranch`: the same push of a plan branch at a merged commit to the remote of its target's upstream, so
 *   another repository's plan can pin it by git (`plan-approval.ts`)
 * - `startLandHook`: `hooks.after_land` (contract after-land-hook), detached in the main checkout, so it may outlive its
 *   caller; it also carries a refused push, so the declaring session hears of both once (`plans` notices). Its files in
 *   `land-hooks/` of the factory home: `<id>.json` the declaration, `<id>.log` the output, `<id>.exit` the exit code
 * - Once per landing, also across restarts: the id derives from (repo, branch, commit) and the declaration is created
 *   exclusively before the job starts; a start that fails removes it again, so a later start can run it
 * - A kind of `src/base/job.ts`: it owns the runner's lock; the runner writes `.exit` before `runJob` gives the lock up
 * - The commands run in order; the first that fails ends the run with its exit code
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hookTimeoutMs, type FactoryConfig } from "../base/config.ts";
import { git } from "../base/git.ts";
import { jobsOf, runJob, startJob, type JobKind } from "../base/job.ts";
import { runCommand } from "../base/run.ts";
import { factoryHome } from "../base/settings.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { errorText, FactoryError, ifMissing, short, writeAtomic } from "../base/util.ts";

export interface LandHook {
  repo: string;
  /** The target branch that moved. */
  branch: string;
  commit: string;
  /** The plan's store for a plan's landing, null for a task's merge. */
  plan: string | null;
  /** The declaring Pi session, null from the CLI. */
  origin: string | null;
  commands: string[][];
  /** Git's error line of the landing's refused push (`PushOutcome.error`), null when none was refused. */
  pushError: string | null;
}

/** What a landing's push did. */
export interface PushOutcome {
  /** The line the task record and `plans.finish` show: pushed, not pushed or refused. */
  line: string;
  /** Git's error line of a refused push, else null. */
  error: string | null;
}

export interface LandHookEnd extends LandHook {
  origin: string;
  id: string;
  exitCode: number;
  /** The last `TAIL_LINES` lines of its output. */
  tail: string;
  log: string;
}

/** A hook's declaration and its exit code, null while it runs. */
type LandHookRecord = LandHook & { exitCode: number | null };

const TAIL_LINES = 10;
/** The exit code of a command that could not be started (not found, not executable), as a shell answers it. */
const NOT_STARTED_EXIT = 127;
/** Hex digits of a hook's id: unique enough among one factory home's landings. */
const ID_LENGTH = 32;

export const landHooksDir = () => join(factoryHome(), "land-hooks");
const declarationPath = (id: string) => join(landHooksDir(), `${id}.json`);
const logPath = (id: string) => join(landHooksDir(), `${id}.log`);
const exitPath = (id: string) => join(landHooksDir(), `${id}.exit`);

const landHookKind: JobKind<LandHookRecord> = {
  name: "land hook",
  runner: join(import.meta.dirname, "land-hook.ts"),
  files: (id) => ({ lock: join(landHooksDir(), `${id}.runner.lock`), log: logPath(id) }),
  ids: async () => {
    const names = await ifMissing(readdir(landHooksDir()), []);
    return names.filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -".json".length));
  },
  read: async (id) => {
    const declaration = await ifMissing(readFile(declarationPath(id), "utf8"), null);
    if (declaration === null) throw new FactoryError("not_found", `no land hook has the id "${id}"`);
    const exit = await ifMissing(readFile(exitPath(id), "utf8"), null);
    return { ...(JSON.parse(declaration) as LandHook), exitCode: exit === null ? null : Number(exit) };
  },
  ended: (record) => record.exitCode !== null,
  origin: (record) => record.origin,
};

/** The variables the hook's commands get on top of the caller's environment. */
export function landHookEnv(hook: LandHook): Record<string, string> {
  const landing = { FACTORY_REPO: hook.repo, FACTORY_BRANCH: hook.branch, FACTORY_COMMIT: hook.commit };
  return hook.plan === null ? landing : { ...landing, FACTORY_PLAN: hook.plan };
}

function landHookId({ repo, branch, commit }: LandHook): string {
  return createHash("sha256").update(`${repo}\0${branch}\0${commit}`).digest("hex").slice(0, ID_LENGTH);
}

/** Creates the declaration of `id` unless it exists; false when it did: that landing's hook started already. */
async function declare(id: string, hook: LandHook): Promise<boolean> {
  try {
    await writeFile(declarationPath(id), JSON.stringify(hook), { flag: "wx" });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

/**
 * Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`, once per landing. Nothing to
 * run or tell (no commands, no refused push): no start.
 */
export async function startLandHook(hook: LandHook, env: RunnerEnv): Promise<void> {
  if (hook.commands.length === 0 && hook.pushError === null) return;
  const id = landHookId(hook);
  await mkdir(landHooksDir(), { recursive: true });
  if (!(await declare(id, hook))) return;
  try {
    await startJob(landHookKind, id, { env, vars: landHookEnv(hook), cwd: hook.repo });
  } catch (error) {
    await rm(declarationPath(id), { force: true });
    throw error;
  }
}

/** The upstream of `branch` in `repo` (its tracking remote and the ref there), null when it tracks none. */
async function upstreamOf(repo: string, branch: string): Promise<{ remote: string; ref: string } | null> {
  const tracking = await git(runCommand, repo, ["for-each-ref", "--format=%(upstream:remotename)%00%(upstream:remoteref)", `refs/heads/${branch}`]);
  const [remote, ref] = tracking.split("\0");
  return remote && ref ? { remote, ref } : null;
}

/** Pushes `refspec` to `remote`; null when it was pushed, else git's error line. */
async function pushRefused(repo: string, remote: string, refspec: string): Promise<string | null> {
  // Nobody could answer a credentials prompt.
  const result = await runCommand(["git", "push", remote, refspec], { cwd: repo, env: { GIT_TERMINAL_PROMPT: "0" }, timeoutMs: hookTimeoutMs() });
  if (result.exitCode === 0) return null;
  const lines = result.output.split("\n").map((line) => line.trim());
  return lines.find((line) => /^(error|fatal):|^! /.test(line)) ?? (result.timedOut ? `git push timed out after ${hookTimeoutMs()} ms` : `git push exited ${result.exitCode}`);
}

/** Pushes `branch`, landed at `commit`, to its upstream; null with `push: false`. */
export async function pushLanded(repo: string, branch: string, commit: string, config: FactoryConfig): Promise<PushOutcome | null> {
  if (!config.push) return null;
  const upstream = await upstreamOf(repo, branch);
  if (upstream === null) return { line: "not pushed: no upstream", error: null };
  const error = await pushRefused(repo, upstream.remote, `refs/heads/${branch}:${upstream.ref}`);
  if (error === null) return { line: `pushed ${branch} to ${upstream.remote} at ${short(commit)}`, error: null };
  return { line: `push refused: ${error}`, error };
}

/**
 * Pushes `commit` as `refs/heads/<branch>` to the remote of `target`'s upstream; answers the pushed ref
 * (`<remote>/<branch> at <commit>`) or why it was not pushed.
 */
export async function pushPlanBranch(repo: string, branch: string, target: string, commit: string, config: FactoryConfig): Promise<string> {
  if (!config.push) return "not pushed: push: false";
  const upstream = await upstreamOf(repo, target);
  if (upstream === null) return `not pushed: ${target} has no upstream`;
  const error = await pushRefused(repo, upstream.remote, `${commit}:refs/heads/${branch}`);
  return error === null ? `${upstream.remote}/${branch} at ${commit}` : `not pushed: push refused: ${error}`;
}

/** The ended hooks `origin` declared. */
export async function endedLandHooksOf(origin: string): Promise<LandHookEnd[]> {
  const jobs = await jobsOf(landHookKind, origin);
  const ended: LandHookEnd[] = [];
  for (const { id, record, state } of jobs) {
    if (state !== "ended") continue;
    const { exitCode, ...hook } = record;
    const output = await ifMissing(readFile(logPath(id), "utf8"), "");
    const tail = output.trimEnd().split("\n").slice(-TAIL_LINES).join("\n");
    ended.push({ ...hook, origin, id, exitCode: exitCode as number, tail, log: logPath(id) });
  }
  return ended;
}

/** Runs the commands with the runner's stdio (the log file); the exit code of the first that fails, else 0. */
async function runCommands(commands: string[][]): Promise<number> {
  for (const argv of commands) {
    console.log(`$ ${argv.join(" ")}`);
    let exitCode: number;
    try {
      exitCode = await Bun.spawn(argv, { stdio: ["ignore", "inherit", "inherit"] }).exited;
    } catch (error) {
      console.error(errorText(error));
      exitCode = NOT_STARTED_EXIT;
    }
    if (exitCode !== 0) return exitCode;
  }
  return 0;
}

if (import.meta.main) {
  const id = process.argv[2] ?? "";
  await runJob(landHookKind, id, async () => {
    const { commands } = JSON.parse(await readFile(declarationPath(id), "utf8")) as LandHook;
    const exitCode = await runCommands(commands);
    await writeAtomic(exitPath(id), String(exitCode));
  });
}
