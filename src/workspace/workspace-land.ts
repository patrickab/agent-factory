/**
 * `workspaces.land`: lands a workspace's work on its target as a detached job (`landJob`, runner
 * `workspace-land-runner.ts`; contract `workspaces`, section Land of `workspace-internals`).
 * - The merge is `mergeTask` as a task outside a wave merges: `gates` and `task_gates` with the task-gate env, the
 *   module map rendered, then the push and `hooks.after_land`; stale map notes never refuse it (no map tools outside)
 * - The committer writes the message from the diff in a slot of its own at a snapshot commit; its cost goes to `costs`
 * - A refusal leaves the work's files as they were (committed onto the branch) and the state `open` (`conflict` while
 *   the sync's markers stay: the sync's own marker check, before anything is committed); `lastLand` names the reason,
 *   its `detail` the way out
 * - At most once: the merge's intent (`<id>.intent.json` under `workspace-lands/`) is written before the target moves;
 *   a resumed job whose target holds that commit finishes the landing and merges nothing
 * - The record stays `landing` until push and hook started, so a runner that dies before is resumed and finishes them;
 *   an error after the target holds the intent's commit is no refusal: the record stays `landing` for that resume
 */
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { WorkspaceView } from "../answers.ts";
import { withRoleSlot } from "../agents/role-child.ts";
import { loadTaskFiles, type FactoryConfig } from "../base/config.ts";
import { conflictMarkerFiles, git, isAncestor, snapshotCommit, snapshotTree, treeDiff, type TaskDiff } from "../base/git.ts";
import { readJob, startJob, type JobKind } from "../base/job.ts";
import { runCommand } from "../base/run.ts";
import { factoryHome, loadSettings, resolveSettings } from "../base/settings.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { errorText, FactoryError, ifMissing, isBusy, short, writeAtomic } from "../base/util.ts";
import { writeCommitMessage } from "../task/commit-writer.ts";
import { commitMessageFallback, type CommitMessage } from "../task/commitmsg.ts";
import { pushLanded, startLandHook } from "../task/land-hook.ts";
import { mergeTask, saveDeadTaskWork, type MergedTask, type MergeResult } from "../task/merge.ts";
import type { MergeIntentData } from "../task/state.ts";
import { resumeReview } from "./workspace-review.ts";
import { findWorkspace, listWorkspaces, releaseWorkspace, restingState, updateWorkspace, type WorkspaceRecord } from "./workspaces.ts";

type LandOutcome = NonNullable<WorkspaceView["lastLand"]>;
type Refusal = Extract<LandOutcome, { ok: false }>;

const LANDABLE_STATES: readonly WorkspaceRecord["state"][] = ["open", "conflict"];

const landsDir = (): string => join(factoryHome(), "workspace-lands");
const intentPath = (id: string): string => join(landsDir(), `${id}.intent.json`);
const workspaceCaller = (id: string) => ({ kind: "workspace", id }) as const;

export const landJob: JobKind<WorkspaceRecord> = {
  name: "workspace land",
  runner: join(import.meta.dirname, "workspace-land-runner.ts"),
  files: (id) => ({ lock: join(landsDir(), `${id}.lock`), log: join(landsDir(), `${id}.log`) }),
  ids: async () => (await listWorkspaces()).map((record) => record.id),
  read: findWorkspace,
  ended: (record) => record.state !== "landing",
  origin: () => null,
};

/** Puts the workspace in state `landing` at once and starts its land job. */
export async function startLand(id: string, env: RunnerEnv): Promise<WorkspaceRecord> {
  const { id: exactId, repo } = await findWorkspace(id);
  const toLanding = (record: WorkspaceRecord): WorkspaceRecord => {
    if (!LANDABLE_STATES.includes(record.state)) throw new FactoryError("refused", `workspace ${short(record.id)} is ${record.state}: only an open workspace lands`);
    return { ...record, state: "landing" };
  };
  // Written under the job's lock, so a reader never sees `landing` without its runner and resumes it twice.
  let landing = null as WorkspaceRecord | null;
  await mkdir(landsDir(), { recursive: true });
  await startJob(landJob, exactId, {
    env,
    cwd: repo,
    declare: async () => {
      landing = await updateWorkspace(exactId, toLanding);
    },
    discard: async () => {
      await updateWorkspace(exactId, (record) => ({ ...record, state: restingState(record.conflict) }));
    },
  });
  if (landing === null) throw new Error(`workspace ${short(exactId)}: its land job started without its declaration`);
  return landing;
}

/** Starts an interrupted land of a `landing` workspace again; nothing while its job runs. */
async function resumeLand(record: WorkspaceRecord, env: RunnerEnv): Promise<void> {
  if (record.state !== "landing") return;
  if ((await readJob(landJob, record.id)).state !== "interrupted") return;
  await mkdir(landsDir(), { recursive: true });
  // Another reader resumed it first.
  await startJob(landJob, record.id, { env, cwd: record.repo }).catch((error: unknown) => {
    if (!isBusy(error)) throw error;
  });
}

/** Starts the interrupted job of a `landing` or `reviewing` record again; nothing for any other. */
export async function resumeWorkspaceJob(record: WorkspaceRecord, env: RunnerEnv): Promise<void> {
  if (record.state === "landing") await resumeLand(record, env);
  if (record.state === "reviewing") await resumeReview(record, env);
}

/** Records the intent of the land's merge right before the target moves; the resume reads it. */
export async function recordLandIntent(id: string, intent: MergeIntentData): Promise<void> {
  await mkdir(landsDir(), { recursive: true });
  await writeAtomic(intentPath(id), JSON.stringify(intent));
}

/** The land job's work (its runner calls it): lands the `landing` workspace `id` or records why not. */
export async function landWorkspace(id: string, env: RunnerEnv): Promise<void> {
  const record = await findWorkspace(id);
  if (record.state !== "landing") return;
  try {
    const landed = await landedIntent(record);
    if (landed !== null) {
      const { config } = await loadTaskFiles(runCommand, record.repo, landed.before);
      await finishLanding(record, landed.commit, config, env);
    } else {
      await rm(intentPath(id), { force: true });
      await land(record, env);
    }
  } catch (error) {
    // A release that failed after the landing leaves the record `landed`: the runner's log keeps why.
    if ((await findWorkspace(id)).state !== "landing") throw error;
    // The commit is on the target: a refusal would make the next land `empty` and never release the workspace.
    if ((await landedIntent(record)) !== null) throw error;
    await endRefused(id, refusal("failed", `${errorText(error)}; land again once that is fixed`), { markersChecked: false });
  }
  await rm(intentPath(id), { force: true });
}

/** The intent of an earlier run of this land whose commit the target holds: that run landed it. */
async function landedIntent(record: WorkspaceRecord): Promise<MergeIntentData | null> {
  const text = await ifMissing(readFile(intentPath(record.id), "utf8"), null);
  if (text === null) return null;
  const intent = JSON.parse(text) as MergeIntentData;
  const isLanded = await isAncestor(runCommand, record.repo, intent.commit, `refs/heads/${record.target}`);
  return isLanded ? intent : null;
}

async function land(record: WorkspaceRecord, env: RunnerEnv): Promise<void> {
  const root = worktreeOf(record);
  const base = await git(runCommand, root, ["merge-base", "HEAD", `refs/heads/${record.target}`]);
  const tree = await snapshotTree(runCommand, root);
  const diff = await treeDiff(runCommand, root, base, tree);
  if (diff.paths.length === 0) return endRefused(record.id, refusal("empty", `the worktree holds no change against ${record.target}: nothing to land`));
  // The sync's check of its markers: refused before the committer runs and before they are committed.
  const marked = await conflictMarkerFiles(runCommand, root, "HEAD", tree);
  if (marked.length > 0) return endRefused(record.id, refusal("conflict", `conflict markers are left in ${marked.join(", ")}: resolve them, then land again`));
  const { config } = await loadTaskFiles(runCommand, root, base);
  const message = await commitMessage(record, root, diff);
  const task: MergedTask = { title: record.title, request: "", settings: { branch: record.target, maxRounds: 1 }, branch: record.branch, mainBranch: record.target, baseSha: base };
  const log = (text: string) => console.error(`workspace ${short(record.id)}: ${text}`);
  const { result } = await mergeTask({
    recordAs: { kind: "merge", wave: null, plan: null, task: null, taskId: null },
    exec: runCommand,
    cleanup: runCommand,
    root,
    round: 0,
    task,
    config,
    intent: (intent) => recordLandIntent(record.id, intent),
    status: log,
    message,
    // A task outside a wave's merge gates; no round ran them before.
    gates: [...config.gates, ...config.task_gates],
    roundGates: [],
    baseEnv: true,
    ignoreStaleNotes: true,
    renderFailed: log,
  });
  if (result.kind !== "merged") return endRefused(record.id, refusalOf(result, record));
  if (result.merge.error !== null) log(result.merge.error);
  // `merged` always carries the landed commit; `MergeData` types it for every outcome.
  await finishLanding(record, result.merge.commit as string, config, env);
}

/** The committer's message for `diff`, run at a snapshot commit of the worktree; the title's fallback when it gives none. */
async function commitMessage(record: WorkspaceRecord, root: string, diff: TaskDiff): Promise<CommitMessage> {
  const snapshot = await snapshotCommit(runCommand, root, "factory: the workspace's change for its commit message");
  const caller = workspaceCaller(record.id);
  const settings = resolveSettings([await loadSettings(record.repo)]);
  const slotRequest = { repo: record.repo, checkout: { commit: snapshot }, owner: caller, child: true, cancelled: () => false, saveDeadHolderWork: saveDeadTaskWork };
  const run = await withRoleSlot(slotRequest, (slot) =>
    writeCommitMessage({ slot, dir: join(landsDir(), record.id, "committer"), caller, diff, settings, log: (text) => console.error(text), cancelled: () => false }),
  );
  if (run === null) return commitMessageFallback(record.title);
  const cost = { role: "committer" as const, usd: run.usage.cost, at: new Date().toISOString() };
  await updateWorkspace(record.id, (current) => ({ ...current, costs: [...current.costs, cost] }));
  return run.message ?? commitMessageFallback(record.title);
}

/** Push and `hooks.after_land` as a landing of a task outside a wave starts them, then `landed` and the release. */
async function finishLanding(record: WorkspaceRecord, commit: string, config: FactoryConfig, env: RunnerEnv): Promise<void> {
  const { repo, target } = record;
  // Neither undoes the landing: a failure is only logged.
  try {
    const push = await pushLanded(repo, target, commit, config);
    if (push !== null) console.error(push.line);
    await startLandHook({ repo, branch: target, commit, plan: null, origin: null, commands: config.hooks.after_land, pushError: push?.error ?? null }, env);
  } catch (error) {
    console.error(`workspace ${short(record.id)}: hooks.after_land did not start for the landed commit ${commit}: ${errorText(error)}`);
  }
  await updateWorkspace(record.id, (current) => ({ ...current, state: "landed", conflict: null, lastLand: { ok: true, commit } }));
  await releaseWorkspace(record.id);
}

/** Back to `open` (or `conflict`) with `outcome`; a refusal that checked the markers for other reasons than a conflict found none left. */
async function endRefused(id: string, outcome: Refusal, { markersChecked = true } = {}): Promise<void> {
  await updateWorkspace(id, (current) => {
    const conflict = outcome.reason === "conflict" || !markersChecked ? current.conflict : null;
    return { ...current, state: restingState(conflict), conflict, lastLand: outcome };
  });
}

function refusalOf(result: Exclude<MergeResult, { kind: "merged" }>, record: WorkspaceRecord): Refusal {
  const { target, repo } = record;
  const landAgain = "then land again";
  switch (result.kind) {
    case "conflict":
      return refusal("conflict", `the change conflicts with ${target} on ${result.files.join(", ")}: workspaces.sync brings ${target} in with conflict markers, resolve them, ${landAgain}`);
    case "conflict_markers":
      return refusal("conflict", `conflict markers are left in ${result.files.join(", ")}: resolve them, ${landAgain}`);
    case "gate_failed": {
      const { argv, outputTail } = result.run.failing;
      return refusal("gates", `the gate ${argv.join(" ")} failed: fix the worktree, ${landAgain}\n${outputTail}`);
    }
    case "failed": {
      const error = result.merge.error ?? "the merge failed";
      if (result.movedEveryAttempt) return refusal("moved", `${target} moved during each attempt of the land: land again`);
      if (result.checkoutCollides) return refusal("failed", `${error}: commit or stash ${result.checkoutCollides.join(", ")} in the primary checkout ${repo}, ${landAgain}`);
      return refusal("failed", `${error}; ${landAgain} once that is fixed`);
    }
    // Neither occurs for a workspace: its branch is committed by the merge and stale notes are ignored.
    case "dirty":
    case "stale_notes":
      return refusal("failed", `the merge ended ${result.kind}; ${landAgain}`);
  }
}

const refusal = (reason: Refusal["reason"], detail: string): Refusal => ({ ok: false, reason, detail });

function worktreeOf(record: WorkspaceRecord): string {
  if (record.path === null) throw new Error(`workspace ${short(record.id)} holds no worktree`);
  return record.path;
}
