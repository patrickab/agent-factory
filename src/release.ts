/**
 * Releases of the factory (contract `factory-release`): the code the `factory` command, every runner and Pi's plugin
 * run is `<factory home>/releases/current`, and only a promotion moves it. A landing changes the repository, never
 * the release.
 * - `bun src/release.ts promote <repo> [commit]`: builds the release of the commit (default `HEAD`), runs its one-time
 *   scripts, checks that it reads this machine's state, then points `current` at it and `previous` at the one it left
 * - `bun src/release.ts rollback <repo>`: swaps `current` and `previous`
 * - `bun src/release.ts status <repo>`: the current and previous release and the commits waiting for a promotion
 * - A release is the `git archive` tree of its commit plus `bun install --frozen-lockfile`; it is built under a
 *   temporary name and renamed once complete, so a `<commit>` folder is always whole and is reused, never rebuilt
 * - A promotion only moves forward: to a commit that is, or descends from, the current one. A link is switched by
 *   renaming a fresh symlink over it, so a reader sees the old or the new release, never a mix
 * - One-time scripts the range adds run once ever (`one-time-scripts.done`, appended before the run) before the check
 *   and the switch. A failed check leaves `current` where it was, with the scripts run: the error says so
 * - A release other than `current` and `previous` is removed unless a process still runs from it. The whole
 *   promotion or rollback holds `publish.lock`
 * - Pi loads the plugin when a session starts: an open session runs the release it started with until `/reload`
 */
import { appendFile, mkdir, mkdtemp, readdir, readFile, readlink, rename, rm, stat, symlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { git, isAncestor, nulList } from "./base/git.ts";
import { withLock } from "./base/lock.ts";
import { runCommand } from "./base/run.ts";
import { factoryHome } from "./base/settings.ts";
import { errorText, ifMissing, outputTail } from "./base/util.ts";

const ONE_TIME_SCRIPT = /^scripts\/(migrate|remove|drop|backfill)-[^/]*\.ts$/;

function releasesDir(): string {
  return join(factoryHome(), "releases");
}

/** Runs `act` as the Publish step `step` of `commit`: its failure names the commit and the step. */
async function step<T>(commit: string, name: string, act: () => Promise<T>): Promise<T> {
  try {
    return await act();
  } catch (error) {
    throw new Error(`release: ${commit}: ${name}: ${errorText(error)}`);
  }
}

/** Runs `argv` in `cwd`; throws with the end of its output when it fails. */
async function run(argv: string[], cwd: string): Promise<void> {
  const result = await runCommand(argv, { cwd });
  if (result.exitCode !== 0 || result.killed) throw new Error(`${argv.join(" ")}: ${outputTail(result.output)}`);
}

/** The commit the link `name` (`current`, `previous`) points at, null without one. */
async function linkedCommit(name: string): Promise<string | null> {
  return ifMissing(readlink(join(releasesDir(), name)), null);
}

/** Removes the folders and archives of builds a killed Publish left; safe because `publish.lock` admits one Publish. */
async function removeAbandonedBuilds(): Promise<void> {
  const names = await readdir(releasesDir());
  await Promise.all(names.filter((name) => name.startsWith(".building-")).map((name) => rm(join(releasesDir(), name), { recursive: true, force: true })));
}

/** Builds the release of `commit` unless it exists: tree and node_modules in a temporary folder, renamed once complete. */
async function buildRelease(repo: string, commit: string): Promise<string> {
  const release = join(releasesDir(), commit);
  if (existsSync(release)) return release;
  await removeAbandonedBuilds();
  const building = await mkdtemp(join(releasesDir(), `.building-${commit}-`));
  try {
    const archive = `${building}.tar`;
    await step(commit, "git archive", async () => {
      await git(runCommand, repo, ["archive", "--format=tar", `--output=${archive}`, commit]);
      await run(["tar", "-xf", archive, "-C", building], building);
    }).finally(() => rm(archive, { force: true }));
    await step(commit, "bun install", () => run(["bun", "install", "--frozen-lockfile"], building));
    await step(commit, "complete", () => rename(building, release));
  } catch (error) {
    await rm(building, { recursive: true, force: true });
    throw error;
  }
  return release;
}

/** The one-time scripts `from..to` adds, in byte order. */
async function addedOneTimeScripts(repo: string, from: string, to: string): Promise<string[]> {
  const addedPaths = await git(runCommand, repo, ["diff", "--diff-filter=A", "--name-only", "-z", `${from}..${to}`]);
  return nulList(addedPaths).filter((path) => ONE_TIME_SCRIPT.test(path)).sort();
}

/** Runs, once ever, the one-time scripts `from..commit` adds, from the release `release`; answers the ones it ran. */
async function runOneTimeScripts(repo: string, release: string, from: string, commit: string): Promise<string[]> {
  const scripts = await step(commit, "one-time scripts", () => addedOneTimeScripts(repo, from, commit));
  const doneFile = join(releasesDir(), "one-time-scripts.done");
  const done = new Set((await ifMissing(readFile(doneFile, "utf8"), "")).split("\n"));
  const pending = scripts.filter((path) => !done.has(path));
  for (const script of pending) {
    await step(commit, `one-time script ${script}`, async () => {
      await appendFile(doneFile, `${script}\n`);
      await run(["bun", script], release);
    });
  }
  return pending;
}

/** Atomically points the link `name` at the release of `commit`. */
async function switchLink(name: string, commit: string): Promise<void> {
  const link = join(releasesDir(), name);
  const fresh = `${link}.${process.pid}.tmp`;
  await rm(fresh, { force: true });
  await symlink(commit, fresh);
  await rename(fresh, link);
}

/** What a release passes before it becomes current. */
export interface ReleaseChecks {
  /** Before its one-time scripts run: needs nothing of this machine's factory state. */
  sound(release: string): Promise<void>;
  /** After its one-time scripts ran, on the state they left. */
  readsLiveState(release: string): Promise<void>;
}

/** The end-to-end scenarios (`src/scenarios/`): the real `pi` with the release's plugin, a faked model, a home of their own. */
async function passesScenarios(release: string): Promise<void> {
  await run(["bun", "test", SCENARIOS_DIR], release);
}

/** The release's own CLI reads this machine's factory state. */
async function readsLiveState(release: string): Promise<void> {
  const cli = join(release, "src", "cli.ts");
  for (const args of [["help"], ["waves.list", "{}"], ["tasks.list", "{}"]]) await run(["bun", cli, ...args], release);
}

const RELEASE_CHECKS: ReleaseChecks = { sound: passesScenarios, readsLiveState };

/** How long a release stays after it was built: an open Pi session loads its plugin files from the release it started with. */
const RELEASE_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Removes every release older than `RELEASE_KEPT_MS` but `current` and `previous` that no process runs from; answers
 * the removed commits. Age, not use, decides: a Pi session that loaded the plugin does not name the release in its
 * command line, so no process listing finds it.
 */
async function pruneReleases(): Promise<string[]> {
  const kept = new Set([await linkedCommit("current"), await linkedCommit("previous")]);
  const removed: string[] = [];
  for (const name of await readdir(releasesDir())) {
    if (!/^[0-9a-f]{40}$/.test(name) || kept.has(name)) continue;
    const release = join(releasesDir(), name);
    if (Date.now() - (await stat(release)).mtimeMs < RELEASE_KEPT_MS) continue;
    const users = await runCommand(["pgrep", "-f", `${release}/`], { cwd: releasesDir() });
    if (users.exitCode === 0) continue;
    await rm(release, { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}

/** The end-to-end scenario tests, relative to the repository. */
export const SCENARIOS_DIR = "src/scenarios";

const RELOAD_NOTE = "open Pi sessions run the release they started with until /reload";

/**
 * Promote (contract `factory-release`): builds the release of `commit` of `repo` and, when it moves forward and
 * passes `checks`, makes it current. Answers what it did, one line each.
 */
export async function promote(repo: string, commit: string, checks: ReleaseChecks = RELEASE_CHECKS): Promise<string> {
  await mkdir(releasesDir(), { recursive: true });
  const lock = join(releasesDir(), "publish.lock");
  return withLock(lock, "another release is being promoted", Infinity, async () => {
    const sha = await step(commit, "resolve commit", () => git(runCommand, repo, ["rev-parse", "--verify", `${commit}^{commit}`]));
    const current = await linkedCommit("current");
    if (current === sha) return `release ${sha} is current already`;
    const release = await buildRelease(repo, sha);
    const movesForward = current === null || (await step(sha, "ancestry", () => isAncestor(runCommand, repo, current, sha)));
    if (!movesForward) return `release ${sha} built; current stays ${current}, which ${sha} does not descend from`;
    await step(sha, "scenarios", () => checks.sound(release));
    const ranScripts = current === null ? [] : await runOneTimeScripts(repo, release, current, sha);
    try {
      await step(sha, "check", () => checks.readsLiveState(release));
    } catch (error) {
      const scriptsNote = ranScripts.length === 0 ? "" : `; its one-time scripts ran and stay applied: ${ranScripts.join(", ")}`;
      throw new Error(`${errorText(error)}\ncurrent stays ${current ?? "unset"}${scriptsNote}`);
    }
    if (current !== null) await step(sha, "switch previous", () => switchLink("previous", current));
    await step(sha, "switch", () => switchLink("current", sha));
    const removed = await pruneReleases();
    return [
      `release ${sha} is current`,
      ...(current === null ? [] : [`previous: ${current}`]),
      ...(ranScripts.length === 0 ? [] : [`one-time scripts run: ${ranScripts.join(", ")}`]),
      ...(removed.length === 0 ? [] : [`removed: ${removed.join(", ")}`]),
      RELOAD_NOTE,
    ].join("\n");
  });
}

/** Rollback: swaps `current` and `previous`. One-time scripts of the release it leaves stay applied; it names them. */
export async function rollback(repo: string): Promise<string> {
  const lock = join(releasesDir(), "publish.lock");
  return withLock(lock, "another release is being promoted", Infinity, async () => {
    const current = await linkedCommit("current");
    const previous = await linkedCommit("previous");
    if (current === null || previous === null) throw new Error("release: no previous release to roll back to");
    if (!existsSync(join(releasesDir(), previous))) throw new Error(`release: the previous release ${previous} is gone`);
    // A rollback must work when the repository cannot name the range: it then names no script
    const scripts = await addedOneTimeScripts(repo, previous, current).catch(() => []);
    await switchLink("current", previous);
    await switchLink("previous", current);
    return [
      `release ${previous} is current again`,
      `previous: ${current}`,
      ...(scripts.length === 0 ? [] : [`one-time scripts of ${current} stay applied, ${previous} may not read what they rewrote: ${scripts.join(", ")}`]),
      RELOAD_NOTE,
    ].join("\n");
  });
}

/** Status: the current and previous release and the commits of `repo`'s `HEAD` that wait for a promotion. */
export async function status(repo: string): Promise<string> {
  const current = await linkedCommit("current");
  const previous = await linkedCommit("previous");
  if (current === null) return "no release yet: promote the first one";
  const waiting = await git(runCommand, repo, ["log", "--oneline", `${current}..HEAD`]);
  const waitingLines = waiting === "" ? [] : waiting.split("\n");
  return [
    `current: ${current}`,
    `previous: ${previous ?? "none"}`,
    waitingLines.length === 0 ? "waiting: nothing, HEAD is the current release" : `waiting: ${waitingLines.length} commits\n${waitingLines.map((line) => `  ${line}`).join("\n")}`,
  ].join("\n");
}

if (import.meta.main) {
  const [command, repo, commit] = process.argv.slice(2);
  const commands: Record<string, (repo: string) => Promise<string>> = {
    promote: (path) => promote(path, commit ?? "HEAD"),
    rollback,
    status,
  };
  const act = command === undefined ? undefined : commands[command];
  if (act === undefined || repo === undefined) {
    console.error("usage: bun src/release.ts promote <repo> [commit] | rollback <repo> | status <repo>");
    process.exit(1);
  }
  try {
    console.log(await act(repo));
  } catch (error) {
    console.error(errorText(error));
    process.exit(1);
  }
}
