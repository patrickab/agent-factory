/**
 * The facts a target sync is built from (contract target-sync), deterministic and without a model: whether a target
 * commit may be synced, which files a sync changes and which of them matter to a branch's work, and the message an
 * affected coder or orchestrator reads. `target-sync.ts` and the task side's sync act on them.
 * - Gate: a plan's landed commit or a wave's merge is green without a proof (its merge ran the gates on that tree);
 *   else a gate proof of the commit decides. A commit whose proof failed stays failing and is never proven again
 * - Affected: the changed files a branch touched, plus the changed files a touched file imports (repo-map's import
 *   graph, direct imports only)
 */
import { listWaves } from "../wave/wave-store.ts";
import { baseProof, proofView, redProof } from "../wave/gates-prove.ts";
import { commitSubjects } from "../wave/wave-fixes.ts";
import type { WaveFile } from "../wave/wave-record.ts";
import { git, nulList, worktreeChangedPaths } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { readRepository } from "repo-map";
import { readPlanState } from "./plan-state.ts";
import { findBrainstorm } from "./brainstorm.ts";

export type TargetGate = { state: "green" } | { state: "pending"; proof: string } | { state: "failing"; proof: string; step: string };

const GREEN: TargetGate = { state: "green" };

/** Lines of diff one sync message shows at most, over all its files. */
export const SYNC_DIFF_LINES = 400;

/**
 * Whether `commit` of `target` may be synced. A commit no plan landed and no wave merged is proven (`baseProof`, a
 * passed, flaky or running proof reused) with `fallbackOrigin` told of its end: every commit the factory authored is
 * green already, so the author of an unproven commit is outside it.
 */
export async function targetGate(repo: string, target: string, commit: string, fallbackOrigin: string | null, env: RunnerEnv): Promise<TargetGate> {
  const waves = await listWaves({ repo });
  if (waves.some((wave) => wave.fold.merge?.to === commit)) return GREEN;
  if (await isLandedByPlan(waves, commit)) return GREEN;
  const red = await redProof(repo, commit);
  if (red !== undefined) return { state: "failing", proof: red.id, step: red.failing?.step ?? "" };
  const proofId = await baseProof(repo, target, commit, fallbackOrigin, null, env);
  if (proofId === null) return GREEN;
  const proof = await proofView(proofId);
  if (proof.state === "running") return { state: "pending", proof: proofId };
  if (proof.state === "failing") return { state: "failing", proof: proofId, step: proof.failing?.step ?? "" };
  return GREEN;
}

/** A plan of `waves` landed `commit` last. */
async function isLandedByPlan(waves: readonly WaveFile[], commit: string): Promise<boolean> {
  const stores = new Set(waves.flatMap((wave) => (wave.declaration.plan === null ? [] : [wave.declaration.plan])));
  for (const store of stores) {
    if ((await readPlanState(store))?.landed?.commit === commit) return true;
  }
  return false;
}

/** Files `from..to` changes, sorted. */
export async function changedFiles(cwd: string, from: string, to: string): Promise<string[]> {
  return nulList(await git(runCommand, cwd, ["diff", "--no-renames", "--name-only", "-z", from, to])).sort();
}

/** Files changed since `base` in `root`: committed plus uncommitted (tracked and untracked), sorted. */
export async function touchedFiles(root: string, base: string): Promise<string[]> {
  return (await worktreeChangedPaths(runCommand, root, base)).sort();
}

/**
 * The changed files that matter to the touched ones, sorted: changed ∩ touched, plus each changed file a touched file
 * imports (repo-map's imports, read at `commit` of `repo`, null = its working tree). Empty = unaffected.
 */
export async function affectedFiles(repo: string, commit: string | null, changed: readonly string[], touched: readonly string[]): Promise<string[]> {
  if (changed.length === 0 || touched.length === 0) return [];
  const changedSet = new Set(changed);
  const snapshot = await readRepository(repo, commit === null ? {} : { commit });
  const importsByFile = new Map(snapshot.files.map((file) => [file.path, file.imports]));
  const overlap = touched.filter((path) => changedSet.has(path));
  const importedChanges = touched.flatMap((path) => importsByFile.get(path) ?? []).filter((path) => changedSet.has(path));
  return [...new Set([...overlap, ...importedChanges])].sort();
}

export interface SyncMessageInput {
  cwd: string;
  from: string;
  to: string;
  files: string[];
  conflicts: string[];
}

/**
 * The message of an affected sync: `conflicts` first (resolving them comes before one's own work), the waves merged
 * in `from..to` with the specifications they served, the subjects of the commits touching `files`, then each file's
 * diff, cut at `SYNC_DIFF_LINES` in total; a file cut or left out is named with the `git diff` that shows it.
 */
export async function syncMessage({ cwd, from, to, files, conflicts }: SyncMessageInput): Promise<string> {
  const range = `${from.slice(0, 8)}..${to.slice(0, 8)}`;
  const sections = [`The target's green commits ${range} were merged into your branch; they change files your work touches or imports.`];
  if (conflicts.length > 0) {
    sections.push(`Conflicts: these files hold conflict markers. Resolving them is the first work, before your own:\n${bulletList(conflicts)}`);
  }
  const served = await servedSpecifications(cwd, from, to);
  if (served.length > 0) sections.push(`Specifications the merged waves served:\n${bulletList(served)}`);
  sections.push(`Changed files that matter to your work:\n${bulletList(files)}`);
  sections.push(`Commits on them:\n${await commitSubjects(cwd, from, to, files)}`);
  sections.push(await cappedDiffs(cwd, from, to, files));
  return sections.join("\n\n");
}

function bulletList(lines: readonly string[]): string {
  return lines.map((line) => `- ${line}`).join("\n");
}

/** Each file's `from..to` diff until `SYNC_DIFF_LINES` are shown; the rest named with its command. */
async function cappedDiffs(cwd: string, from: string, to: string, files: readonly string[]): Promise<string> {
  const shown: string[] = [];
  const named: string[] = [];
  let budget = SYNC_DIFF_LINES;
  for (const file of files) {
    const command = `git diff ${from} ${to} -- ${file}`;
    const diffLines = (await git(runCommand, cwd, ["diff", "--no-color", "--no-ext-diff", from, to, "--", file])).split("\n");
    const kept = diffLines.slice(0, budget);
    budget -= kept.length;
    if (kept.length > 0) shown.push(kept.join("\n"));
    if (kept.length < diffLines.length) named.push(command);
  }
  const diff = shown.length === 0 ? "" : `Diff:\n${shown.join("\n")}`;
  const rest = named.length === 0 ? "" : `Diff cut at ${SYNC_DIFF_LINES} lines; the rest:\n${bulletList(named)}`;
  return [diff, rest].filter((part) => part !== "").join("\n\n");
}

/** `<id> <title> (full text: <specification log>)` of every specification a wave merged in `from..to` served. */
async function servedSpecifications(cwd: string, from: string, to: string): Promise<string[]> {
  const commits = new Set((await git(runCommand, cwd, ["rev-list", `${from}..${to}`])).split("\n"));
  const merged = (await listWaves()).filter((wave) => commits.has(wave.fold.merge?.to ?? ""));
  const lines: string[] = [];
  for (const { declaration } of merged) {
    const ids = declaration.specifications ?? [];
    if (declaration.plan === null || ids.length === 0) continue;
    const plan = await readPlanState(declaration.plan);
    const brainstorm = plan === null ? null : findBrainstorm(plan.brainstormRepo);
    if (brainstorm === null) continue;
    const log = brainstorm.logs.specification;
    const titles = new Map((await log.state()).map((item) => [item.id, item.title as string]));
    for (const id of ids) lines.push(`${id} ${titles.get(id) ?? ""} (wave ${declaration.tag}; full text: ${log.file})`);
  }
  return lines;
}
