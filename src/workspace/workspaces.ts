/**
 * Workspaces (contract `workspaces`): the record of an outside agent's long-lived worktree, its store and its open
 * and release. A workspace is set up as a task outside a wave is: its branch forked from the repository's default
 * branch, its folder a pi-slot prepared by the pool and pinned to `{kind: "workspace", id}`, no `.deps` links.
 * - One JSON record per workspace under `<factory home>/workspaces/`, written only under its lock (`withWorkspace`,
 *   `updateWorkspace`); a step that must not meet a land or review starting (a release, a sync) holds the lock all along.
 *   A released one stays on disk, so a second release answers the same
 * - Every release but the one after a landing first commits the worktree's open work onto the branch (a snapshot
 *   commit: also mid rebase nothing is lost), then unpins the slot; the branch goes only when the target holds it all
 * - A released record keeps `landed` when it landed; `listWorkspaces` leaves out both, they hold no worktree
 * - Nothing here releases on its own: the namespace calls `releaseIdleWorkspaces` at open and list
 */
import { mkdir, readdir, readFile } from "node:fs/promises";
import { totalmem } from "node:os";
import { join } from "node:path";
import { defaultBranch } from "harness-bridge";
import type { WorkspaceState, WorkspaceView } from "../answers.ts";
import { git, snapshotTree } from "../base/git.ts";
import { withLock } from "../base/lock.ts";
import { runCommand } from "../base/run.ts";
import { factoryHome, loadSettings, registeredRepos, resolveSettings } from "../base/settings.ts";
import { byId, FactoryError, ifMissing, short, writeAtomic } from "../base/util.ts";
import { pinSlot, unpinSlot, piSlotCap, type SlotOwner } from "../pool/pi-slots.ts";
import { localBranchExists, requireTarget } from "../task/launch.ts";
import { saveDeadTaskWork } from "../task/merge.ts";

export interface WorkspaceRecord {
  id: string;
  /** The primary checkout. */
  repo: string;
  title: string;
  owner: string | null;
  branch: string;
  target: string;
  path: string | null;
  state: WorkspaceState;
  conflict: WorkspaceView["conflict"];
  lastLand: WorkspaceView["lastLand"];
  review: WorkspaceView["review"];
  createdAt: string;
  lastActiveAt: string;
  /** What each agent the workspace caused cost, USD. */
  costs: { role: "committer" | "reviewer"; usd: number; at: string }[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN_WORK_MESSAGE = "chore: the workspace's open work at its release";
/** States whose workspace holds no worktree any more. */
const ENDED_STATES: readonly WorkspaceState[] = ["landed", "released"];

const workspacesDir = (): string => join(factoryHome(), "workspaces");
const recordPath = (id: string): string => join(workspacesDir(), `${id}.json`);
const lockPath = (id: string): string => join(workspacesDir(), `${id}.lock`);
const slotOwner = (id: string): SlotOwner => ({ kind: "workspace", id });
const isEnded = (record: WorkspaceRecord): boolean => ENDED_STATES.includes(record.state);

async function readRecord(id: string): Promise<WorkspaceRecord> {
  return JSON.parse(await readFile(recordPath(id), "utf8")) as WorkspaceRecord;
}

async function withRecordLock<T>(id: string, act: () => Promise<T>): Promise<T> {
  await mkdir(workspacesDir(), { recursive: true });
  return withLock(lockPath(id), `workspace ${short(id)} is busy`, Infinity, act);
}

async function readAllRecords(): Promise<WorkspaceRecord[]> {
  const names = (await ifMissing(readdir(workspacesDir()), [])).filter((name) => name.endsWith(".json"));
  return Promise.all(names.map((name) => readRecord(name.slice(0, -".json".length))));
}

/** The state of a workspace no job holds: `conflict` while markers remain, else `open`. */
export const restingState = (conflict: WorkspaceRecord["conflict"]): WorkspaceRecord["state"] => (conflict === null ? "open" : "conflict");

/** By id or a unique prefix; `not_found` else. */
export async function findWorkspace(id: string): Promise<WorkspaceRecord> {
  return byId(await readAllRecords(), (record) => record.id, id, "workspace");
}

/** The workspaces that hold a worktree, oldest first; `repo` a primary checkout. */
export async function listWorkspaces(filter: { repo?: string; owner?: string } = {}): Promise<WorkspaceRecord[]> {
  const isListed = (record: WorkspaceRecord): boolean =>
    !isEnded(record) && (filter.repo === undefined || record.repo === filter.repo) && (filter.owner === undefined || record.owner === filter.owner);
  const records = (await readAllRecords()).filter(isListed);
  return records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** `act` on the record `id` (exact), read under its lock that is held until `act` ends; `save` writes a changed record. */
export async function withWorkspace<T>(
  id: string,
  act: (record: WorkspaceRecord, save: (changed: WorkspaceRecord) => Promise<WorkspaceRecord>) => Promise<T>,
): Promise<T> {
  const save = async (changed: WorkspaceRecord): Promise<WorkspaceRecord> => {
    await writeAtomic(recordPath(id), JSON.stringify(changed));
    return changed;
  };
  return withRecordLock(id, async () => act(await readRecord(id), save));
}

/** `change` applied to the record `id` (exact) under its lock, and written. */
export function updateWorkspace(id: string, change: (record: WorkspaceRecord) => WorkspaceRecord): Promise<WorkspaceRecord> {
  return withWorkspace(id, (record, save) => save(change(record)));
}

async function idleDays(repo: string): Promise<number> {
  return resolveSettings([await loadSettings(repo)]).workspaceIdleDays;
}

/** The published view: `base` and `behind` from git, `releasesAt` from `workspaceIdleDays`, `cost` the sum of `costs`, `repo` the primary checkout as `repos.list` names it. */
export async function workspaceView(record: WorkspaceRecord): Promise<WorkspaceView> {
  const { costs, ...fields } = record;
  const releasesAt = isEnded(record) ? null : new Date(Date.parse(record.lastActiveAt) + (await idleDays(record.repo)) * DAY_MS).toISOString();
  const cost = costs.reduce((sum, each) => sum + each.usd, 0);
  return { ...fields, ...(await branchPosition(record)), releasesAt, cost };
}

/** Where the branch stands on its target; a branch deleted at its release (the target holds it all) has no base and is behind by nothing. */
async function branchPosition({ repo, branch, target }: WorkspaceRecord): Promise<{ base: string; behind: number }> {
  if (!(await localBranchExists(repo, branch))) return { base: "", behind: 0 };
  const base = await git(runCommand, repo, ["merge-base", `refs/heads/${branch}`, `refs/heads/${target}`]);
  const behind = Number(await git(runCommand, repo, ["rev-list", "--count", `${base}..refs/heads/${target}`]));
  return { base, behind };
}

/** A new workspace in state `open`; `repo` a primary checkout registered with `repos.add`. */
export async function openWorkspace(input: { repo: string; title: string; owner?: string }): Promise<WorkspaceRecord> {
  const { repo } = input;
  if (!(await registeredRepos()).includes(repo)) throw new FactoryError("not_found", `${repo} is not registered, add it with repos.add first`);
  const target = (await defaultBranch(repo))?.branch;
  if (target === undefined) throw new FactoryError("refused", `${repo} has no default branch to fork a workspace from`);
  await requireTarget(repo, target);
  const id = crypto.randomUUID();
  const branch = `workspace-${short(id)}`;
  await git(runCommand, repo, ["branch", branch, `refs/heads/${target}`]);
  try {
    const slot = await pinSlot({ repo, checkout: { branch }, owner: slotOwner(id), saveDeadHolderWork: saveDeadTaskWork });
    if (slot === null) {
      const cap = piSlotCap(process.env, totalmem());
      throw new FactoryError("busy", `no free pi-slot within the machine's cap of ${cap}: open the workspace again once a task, wave or workspace frees one`);
    }
    const now = new Date().toISOString();
    const record: WorkspaceRecord = {
      id,
      repo,
      title: input.title,
      owner: input.owner ?? null,
      branch,
      target,
      path: slot.dir,
      state: "open",
      conflict: null,
      lastLand: null,
      review: null,
      createdAt: now,
      lastActiveAt: now,
      costs: [],
    };
    await withRecordLock(id, () => writeAtomic(recordPath(id), JSON.stringify(record)));
    return record;
  } catch (error) {
    await unpinSlot(slotOwner(id));
    await git(runCommand, repo, ["branch", "-D", branch]);
    throw error;
  }
}

/**
 * Frees the workspace's slot; its open work committed onto its branch first unless it landed. The branch stays while
 * it holds commits its target lacks. Idempotent; refused while it lands. Under the record's lock: no land starts meanwhile.
 */
export async function releaseWorkspace(id: string): Promise<WorkspaceRecord> {
  const { id: exactId } = await findWorkspace(id);
  return withWorkspace(exactId, async (record, save) => {
    if (record.state === "landing") throw new FactoryError("refused", `workspace ${short(record.id)} is landing: release it once the land ended (tasks.wait)`);
    if (record.path === null) return record;
    if (record.state !== "landed") await commitOpenWork(record.repo, record.path, record.branch);
    await unpinSlot(slotOwner(record.id));
    if (await isHeldByTarget(record)) await git(runCommand, record.repo, ["branch", "-D", record.branch]);
    return save({ ...record, path: null, state: record.state === "landed" ? "landed" : "released" });
  });
}

/** The working tree as a commit on the branch's tip, without touching index or files; nothing when it matches the tip. */
async function commitOpenWork(repo: string, path: string, branch: string): Promise<void> {
  const branchRef = `refs/heads/${branch}`;
  const tip = await git(runCommand, repo, ["rev-parse", branchRef]);
  const tree = await snapshotTree(runCommand, path);
  if (tree === (await git(runCommand, repo, ["rev-parse", `${tip}^{tree}`]))) return;
  const commit = await git(runCommand, repo, ["commit-tree", "--no-gpg-sign", tree, "-p", tip, "-m", OPEN_WORK_MESSAGE]);
  await git(runCommand, repo, ["update-ref", "-m", "factory: workspace release", branchRef, commit, tip]);
}

async function isHeldByTarget({ repo, branch, target }: WorkspaceRecord): Promise<boolean> {
  return (await git(runCommand, repo, ["rev-list", "--count", `refs/heads/${target}..refs/heads/${branch}`])) === "0";
}

/** Releases every open workspace idle longer than its repository's `workspaceIdleDays`; one landing or reviewing waits for its job. */
export async function releaseIdleWorkspaces(): Promise<void> {
  const now = Date.now();
  for (const record of await listWorkspaces()) {
    const isResting = record.state === "open" || record.state === "conflict";
    const isIdle = now - Date.parse(record.lastActiveAt) > (await idleDays(record.repo)) * DAY_MS;
    if (isResting && isIdle) await releaseWorkspace(record.id);
  }
}
