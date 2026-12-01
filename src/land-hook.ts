/**
 * `hooks.after_land`: run detached in the repository's main checkout once `plans.finish` landed a plan, so it may take
 * minutes and outlive its caller. Its files in `land-hooks/` of the factory home: `<id>.json` the declaration,
 * `<id>.log` the output, `<id>.exit` the exit code once it ended. The declaring session hears of the end once
 * (`plans` notices).
 * - The commands run in order; the first that fails ends the run with its exit code
 */
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { lockFile, startRunner, unlockFile } from "./lock.ts";
import { factoryHome } from "./settings.ts";
import type { RunnerEnv } from "./spawn.ts";
import { errorText, ifMissing, writeAtomic } from "./util.ts";

export interface LandHook {
  repo: string;
  /** The target branch the plan landed on. */
  branch: string;
  commit: string;
  plan: string;
  /** The declaring Pi session, null from the CLI and MCP. */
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
const LAND_HOOK_RUNNER_PATH = join(import.meta.dirname, "land-hook.ts");

export const landHooksDir = () => join(factoryHome(), "land-hooks");
const declarationPath = (id: string) => join(landHooksDir(), `${id}.json`);
const logPath = (id: string) => join(landHooksDir(), `${id}.log`);
const exitPath = (id: string) => join(landHooksDir(), `${id}.exit`);
const lockPath = (id: string) => join(landHooksDir(), `${id}.runner.lock`);

/** The variables the hook's commands get on top of the caller's environment. */
export function landHookEnv(hook: LandHook): Record<string, string> {
  return { FACTORY_REPO: hook.repo, FACTORY_BRANCH: hook.branch, FACTORY_COMMIT: hook.commit, FACTORY_PLAN: hook.plan };
}

/** Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`. */
export async function startLandHook(hook: LandHook, env: RunnerEnv): Promise<void> {
  const id = crypto.randomUUID();
  await mkdir(landHooksDir(), { recursive: true });
  await writeAtomic(declarationPath(id), JSON.stringify(hook));
  await lockFile(lockPath(id), `land hook ${id} starts`);
  await startRunner({ lock: lockPath(id), argv: [LAND_HOOK_RUNNER_PATH, id], env, vars: landHookEnv(hook), log: logPath(id), cwd: hook.repo });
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
