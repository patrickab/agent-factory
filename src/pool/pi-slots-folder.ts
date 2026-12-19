/**
 * The folder side of the pi-slot pool (`pi-slots.ts` calls it while it holds the slot's lease).
 * - `prepareSlotFolder` leaves a slot folder at exactly a checkout: tracked files of that branch or commit, no other
 *   file but the overlay `.venv`, the `node_modules` snapshots and the submodule files
 * - Commits nothing: uncommitted changes in a reused or removed folder are discarded
 * - `<git dir>/pi-slot.packages.json` records per package directory the lockfile hash its `node_modules` matches:
 *   a snapshot is cloned again once it differs from the checkout's lockfile; `hooks.after_create` runs after any clone,
 *   and in a new folder that cloned nothing
 * - After every prepare, new or reused, `.deps/` holds exactly the links of the lease's dependencies (none without);
 *   the reset's `git clean` keeps `/.deps`, the links are replaced afterwards
 */
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, readdirSync, realpathSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { abortLeftoverRebase, dropPackageSnapshots, git, nulList } from "../base/git.ts";
import type { WaveDependency } from "../answers.ts";
import { runAfterCreate } from "../base/config.ts";
import { linkDependencies } from "../base/dependency-checkouts.ts";
import { runCommand } from "../base/run.ts";
import { onPath } from "../base/spawn.ts";
import { FactoryError, outputTail } from "../base/util.ts";

export type SlotCheckout = { branch: string } | { commit: string };
/** The cross-repository dependencies a slot folder links, as shared checkouts of the plan `plan` (its name). */
export type SlotDependencies = { plan: string; dependencies: readonly WaveDependency[] };

/** agent-worktree's list: the first that exists in a package directory is its lockfile. */
const PACKAGE_LOCKFILES = ["bun.lock", "bun.lockb", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"];
const PACKAGES_RECORD = "pi-slot.packages.json";
/** How deep agent-worktree looks for a `node_modules` below the primary checkout. */
const PACKAGE_SEARCH_DEPTH = "4";

/** Package directory (relative, "." for the root) to the sha1 of the lockfile its `node_modules` matches. */
type PackagesRecord = Record<string, string>;

export async function prepareSlotFolder(repo: string, dir: string, checkout: SlotCheckout, dependencies?: SlotDependencies): Promise<void> {
  await assertCheckoutExists(repo, checkout);
  const isNewFolder = !(await isRegisteredWorktree(repo, dir));
  if (isNewFolder) {
    await step("remove leftover directory", () => rm(dir, { recursive: true, force: true }));
    await step("git worktree add", () => git(runCommand, repo, ["worktree", "add", "--quiet", ...checkoutArgs(checkout), dir, checkoutRef(checkout)]));
    await step("copy submodule files", () => copySubmoduleFiles(repo, dir));
  } else {
    await step("abort leftover rebase", () => abortLeftoverRebase(runCommand, dir));
    await step("reset to checkout", () => resetToCheckout(repo, dir, checkout));
  }
  await step("remove .venv", () => rm(join(dir, ".venv"), { recursive: true, force: true }));
  await step("agent-venv", () => createOverlayVenv(repo, dir));
  await step("packages", () => refreshPackages(repo, dir, isNewFolder));
  await step("link dependencies", () => linkDependencies(dir, dependencies?.plan ?? "", dependencies?.dependencies ?? []));
}

export async function removeSlotFolder(repo: string, dir: string): Promise<void> {
  if (existsSync(dir)) {
    await step("abort leftover rebase", () => abortLeftoverRebase(runCommand, dir));
    await step("drop package snapshots", () => dropPackageSnapshots(runCommand, dir));
    await step("remove .venv", () => rm(join(dir, ".venv"), { recursive: true, force: true }));
    await step("git worktree remove", () => git(runCommand, repo, ["worktree", "remove", "--force", dir]));
  }
  await step("git worktree prune", () => git(runCommand, repo, ["worktree", "prune"]));
}

/** Runs `action`; a failure becomes FactoryError `failed` naming `name`, a FactoryError passes as it is. */
async function step<T>(name: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof FactoryError) throw error;
    throw new FactoryError("failed", `pi-slot folder, ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function run(argv: string[], cwd: string): Promise<void> {
  const result = await runCommand(argv, { cwd });
  if (result.exitCode !== 0 || result.killed) throw new Error(`${argv.join(" ")}: ${outputTail(result.output)}`);
}

const checkoutRef = (checkout: SlotCheckout): string => ("branch" in checkout ? checkout.branch : checkout.commit);
const checkoutArgs = (checkout: SlotCheckout): string[] => ("branch" in checkout ? [] : ["--detach"]);

async function assertCheckoutExists(repo: string, checkout: SlotCheckout): Promise<void> {
  const object = "branch" in checkout ? `refs/heads/${checkout.branch}` : `${checkout.commit}^{commit}`;
  const result = await runCommand(["git", "rev-parse", "--verify", "--quiet", object], { cwd: repo });
  if (result.exitCode !== 0) throw new FactoryError("not_found", `${checkoutRef(checkout)} is no ${"branch" in checkout ? "branch" : "commit"} of ${repo}`);
}

async function isRegisteredWorktree(repo: string, dir: string): Promise<boolean> {
  if (!existsSync(dir)) return false;
  const listing = await step("git worktree list", () => git(runCommand, repo, ["worktree", "list", "--porcelain"]));
  const folder = realpathSync(dir);
  return listing.split("\n").some((line) => line.startsWith("worktree ") && resolve(line.slice("worktree ".length)) === folder);
}

async function resetToCheckout(repo: string, dir: string, checkout: SlotCheckout): Promise<void> {
  await git(runCommand, dir, ["reset", "--quiet", "--hard"]);
  const keptPaths = ["/.venv", "/.deps", "node_modules", ...(await submodulePaths(repo)).map((path) => `/${path}`)];
  await git(runCommand, dir, ["clean", "-ffdxq", ...keptPaths.flatMap((path) => ["-e", path])]);
  const target = "branch" in checkout ? [checkout.branch] : ["--detach", checkout.commit];
  await git(runCommand, dir, ["checkout", "--quiet", "--force", ...target]);
}

async function createOverlayVenv(repo: string, dir: string): Promise<void> {
  if (onPath("agent-venv") === null || !isExecutable(join(repo, ".venv", "bin", "python"))) return;
  await run(["agent-venv"], dir);
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function submodulePaths(repo: string): Promise<string[]> {
  const listing = await git(runCommand, repo, ["submodule", "foreach", "--quiet", "--recursive", 'printf "%s\\0" "$displaypath"']);
  return nulList(listing);
}

/** The files of every initialised submodule of the primary, without `.git`, into its still empty directory. */
async function copySubmoduleFiles(repo: string, dir: string): Promise<void> {
  for (const path of await submodulePaths(repo)) {
    const target = join(dir, path);
    if (!existsSync(target) || readdirSync(target).length > 0) continue;
    const sources = readdirSync(join(repo, path)).filter((name) => name !== ".git");
    for (const name of sources) await run(["cp", "-a", "--reflink=auto", join(repo, path, name), target], dir);
  }
}

/** Package directories (relative) of the primary checkout that hold a `node_modules`, as agent-worktree finds them. */
async function primaryPackageDirs(repo: string): Promise<string[]> {
  const argv = ["find", ".", "-mindepth", "1", "-maxdepth", PACKAGE_SEARCH_DEPTH, "(", "-name", ".git", "-o", "-name", ".venv", ")", "-prune", "-o", "-name", "node_modules", "-prune", "-print"];
  const result = await runCommand(argv, { cwd: repo, maxStdoutChars: 1_000_000 });
  if (result.exitCode !== 0) throw new Error(`find node_modules: ${outputTail(result.output)}`);
  return result.stdout.split("\n").filter((line) => line !== "").map((line) => dirname(line).replace(/^\.\//, ""));
}

/** sha1 of the package directory's lockfile, "" without one. */
async function lockfileHash(packageDir: string): Promise<string> {
  const lockfile = PACKAGE_LOCKFILES.map((name) => join(packageDir, name)).find((path) => existsSync(path));
  if (lockfile === undefined) return "";
  return createHash("sha1").update(await readFile(lockfile)).digest("hex");
}

async function refreshPackages(repo: string, dir: string, isNewFolder: boolean): Promise<void> {
  const recordPath = join(await git(runCommand, dir, ["rev-parse", "--absolute-git-dir"]), PACKAGES_RECORD);
  const record: PackagesRecord = existsSync(recordPath) ? JSON.parse(await readFile(recordPath, "utf8")) : {};
  const packageDirs = onPath("agent-subvol") === null ? [] : await primaryPackageDirs(repo);
  const mismatched: string[] = [];
  let isCloned = false;
  for (const packageDir of packageDirs) {
    if (!existsSync(join(dir, packageDir))) continue;
    const checkoutHash = await lockfileHash(join(dir, packageDir));
    const modules = join(dir, packageDir, "node_modules");
    if (!existsSync(modules) || record[packageDir] !== checkoutHash) {
      isCloned = true;
      await cloneModules(join(repo, packageDir, "node_modules"), modules);
      record[packageDir] = await lockfileHash(join(repo, packageDir));
    }
    if (record[packageDir] !== checkoutHash) mismatched.push(packageDir);
  }
  const isNothingCloned = Object.keys(record).length === 0;
  // A snapshot cloned from another directory depth keeps its relative `link:` symlinks broken: the hook must repair them
  if (isCloned || mismatched.length > 0 || (isNewFolder && isNothingCloned)) {
    await runAfterCreate(runCommand, dir);
    for (const packageDir of mismatched) record[packageDir] = await lockfileHash(join(dir, packageDir));
  }
  await writeFile(recordPath, JSON.stringify(record));
}

/** Drops `modules` (a snapshot, or the plain directory `agent-subvol drop` leaves) and clones the primary's anew. */
async function cloneModules(primaryModules: string, modules: string): Promise<void> {
  if (existsSync(modules)) {
    await run(["agent-subvol", "drop", modules], dirname(modules));
    await rm(modules, { recursive: true, force: true });
  }
  await run(["agent-subvol", "ensure", primaryModules], dirname(modules));
  await run(["agent-subvol", "clone", primaryModules, modules], dirname(modules));
}
