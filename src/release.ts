/**
 * Releases of the factory (contract `factory-release`): `bun src/release.ts <repo> <commit>` publishes the release of
 * a landed commit, `<factory home>/releases/<commit>/`, and points `releases/current` at it.
 * - A release is the `git archive` tree of its commit plus `bun install --frozen-lockfile`; it is built under a
 *   temporary name and renamed once complete, so a `<commit>` folder is always whole and is reused, never rebuilt
 * - `current` only moves forward: to a commit that is, or descends from, the current one; it is switched by renaming
 *   a fresh symlink over it, so a reader sees the old or the new release, never a mix
 * - One-time scripts the range adds run once ever (`one-time-scripts.done`, appended before the run) before the switch
 * - No code removes a release: a runner keeps the release it started from. The whole Publish holds `publish.lock`
 */
import { appendFile, mkdir, mkdtemp, readdir, readFile, readlink, rename, rm, symlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { git, isAncestor, nulList } from "./git.ts";
import { withLock } from "./lock.ts";
import { runCommand } from "./run.ts";
import { factoryHome } from "./settings.ts";
import { errorText, ifMissing, outputTail } from "./util.ts";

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

/** The commit of the current release, null before the first Publish. */
async function currentCommit(): Promise<string | null> {
  return ifMissing(readlink(join(releasesDir(), "current")), null);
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

/** Runs, once ever and in byte order, the one-time scripts `from..commit` adds, from the release `release`. */
async function runOneTimeScripts(repo: string, release: string, from: string, commit: string): Promise<void> {
  const addedPaths = await step(commit, "one-time scripts", () => git(runCommand, repo, ["diff", "--diff-filter=A", "--name-only", "-z", `${from}..${commit}`]));
  const scripts = nulList(addedPaths).filter((path) => ONE_TIME_SCRIPT.test(path)).sort();
  const doneFile = join(releasesDir(), "one-time-scripts.done");
  const done = new Set((await ifMissing(readFile(doneFile, "utf8"), "")).split("\n"));
  for (const script of scripts.filter((path) => !done.has(path))) {
    await step(commit, `one-time script ${script}`, async () => {
      await appendFile(doneFile, `${script}\n`);
      await run(["bun", script], release);
    });
  }
}

/** Atomically points `current` at the release of `commit`. */
async function switchCurrent(commit: string): Promise<void> {
  const current = join(releasesDir(), "current");
  const fresh = `${current}.${process.pid}.tmp`;
  await rm(fresh, { force: true });
  await symlink(commit, fresh);
  await rename(fresh, current);
}

/** Publish (contract `factory-release`): builds the release of `commit` of `repo` and makes it current when it moves forward. */
export async function publish(repo: string, commit: string): Promise<string> {
  await mkdir(releasesDir(), { recursive: true });
  const lock = join(releasesDir(), "publish.lock");
  return withLock(lock, "another release is being published", Infinity, async () => {
    const sha = await step(commit, "resolve commit", () => git(runCommand, repo, ["rev-parse", "--verify", `${commit}^{commit}`]));
    const release = await buildRelease(repo, sha);
    const current = await currentCommit();
    const movesForward = current === null || (await step(sha, "ancestry", () => isAncestor(runCommand, repo, current, sha)));
    if (!movesForward) return `release ${sha} built; current stays ${current}, which ${sha} does not descend from`;
    if (current !== null) await runOneTimeScripts(repo, release, current, sha);
    await step(sha, "switch", () => switchCurrent(sha));
    return `release ${sha} is current`;
  });
}

if (import.meta.main) {
  const [repo, commit] = process.argv.slice(2);
  if (repo === undefined || commit === undefined) {
    console.error("usage: bun src/release.ts <repo> <commit>");
    process.exit(1);
  }
  try {
    console.log(await publish(repo, commit));
  } catch (error) {
    console.error(errorText(error));
    process.exit(1);
  }
}
