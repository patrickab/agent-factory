/**
 * `hooks.after_land` (contract after-land-hook): run detached in the repository's main checkout once a target branch
 * fast-forwarded, so it may take minutes and outlive its caller: a plan's landing (`plans.finish`) and a lone task's
 * merge (`ops.ts`), never a merge into a wave's or plan's branch. Its files in `land-hooks/` of the factory home:
 * `<id>.json` the declaration, `<id>.log` the output, `<id>.exit` the exit code once it ended. The declaring session
 * hears of the end once (`plans` notices).
 * - Once per landing, also across restarts: the id derives from (repo, branch, commit) and the declaration is created
 *   exclusively; a start whose runner did not start removes it again, so a later start can run it
 * - The commands run in order; the first that fails ends the run with its exit code
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lockFile, startRunner, unlockFile } from "./lock.ts";
import { factoryHome } from "./settings.ts";
import type { RunnerEnv } from "./spawn.ts";
import { errorText, ifMissing, writeAtomic } from "./util.ts";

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
}

export interface LandHookEnd extends LandHook {
  origin: string;
  id: string;
  exitCode: number;
  /** The last `TAIL_LINES` lines of its output. */
  tail: string;
  log: string;
}

const TAIL_LINES = 10;
/** The exit code of a command that could not be started (not found, not executable), as a shell answers it. */
const NOT_STARTED_EXIT = 127;
/** Hex digits of a hook's id: unique enough among one factory home's landings. */
const ID_LENGTH = 32;
const LAND_HOOK_RUNNER_PATH = join(import.meta.dirname, "land-hook.ts");

export const landHooksDir = () => join(factoryHome(), "land-hooks");
const declarationPath = (id: string) => join(landHooksDir(), `${id}.json`);
const logPath = (id: string) => join(landHooksDir(), `${id}.log`);
const exitPath = (id: string) => join(landHooksDir(), `${id}.exit`);
const lockPath = (id: string) => join(landHooksDir(), `${id}.runner.lock`);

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

/** Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`, once per landing. */
export async function startLandHook(hook: LandHook, env: RunnerEnv): Promise<void> {
  const id = landHookId(hook);
  await mkdir(landHooksDir(), { recursive: true });
  if (!(await declare(id, hook))) return;
  try {
    await lockFile(lockPath(id), `land hook ${id} starts`);
    await startRunner({ lock: lockPath(id), argv: [LAND_HOOK_RUNNER_PATH, id], env, vars: landHookEnv(hook), log: logPath(id), cwd: hook.repo });
  } catch (error) {
    await rm(declarationPath(id), { force: true });
    throw error;
  }
}

/** The ended hooks `origin` declared. */
export async function endedLandHooksOf(origin: string): Promise<LandHookEnd[]> {
  const names = await ifMissing(readdir(landHooksDir()), []);
  const ids = names.filter((name) => name.endsWith(".exit")).map((name) => name.slice(0, -".exit".length));
  const ended: LandHookEnd[] = [];
  for (const id of ids) {
    const hook = JSON.parse(await readFile(declarationPath(id), "utf8")) as LandHook;
    if (hook.origin !== origin) continue;
    const exitCode = Number(await readFile(exitPath(id), "utf8"));
    const output = await ifMissing(readFile(logPath(id), "utf8"), "");
    const tail = output.trimEnd().split("\n").slice(-TAIL_LINES).join("\n");
    ended.push({ ...hook, origin, id, exitCode, tail, log: logPath(id) });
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
  const { commands } = JSON.parse(await readFile(declarationPath(id), "utf8")) as LandHook;
  const exitCode = await runCommands(commands);
  await writeAtomic(exitPath(id), String(exitCode));
  await unlockFile(lockPath(id));
}
