/**
 * `workspaces.review`: the factory reviewer judges a workspace's diff against its base, as a detached job (contract
 * `workspaces`, section Review of `workspace-internals`); the runner entry `workspace-review-runner.ts` does the review.
 * - The worktree's state at the call, open work included, is a snapshot commit kept alive by `reviewSnapshotRef`
 *   until the runner ends: a resumed review judges the same state, the outside agent may go on editing meanwhile
 * - A kind of `src/base/job.ts` whose record is the workspace record: the job runs while the state is `reviewing`,
 *   and the runner leaves that state before it gives its lock up
 * - Its pid lock, log and reviewer session live under `<factory home>/workspace-reviews/<id>/`
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { git, snapshotCommit } from "../base/git.ts";
import { readJob, startJob, type JobKind } from "../base/job.ts";
import { runCommand } from "../base/run.ts";
import { factoryHome } from "../base/settings.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { FactoryError, isBusy, short } from "../base/util.ts";
import { findWorkspace, listWorkspaces, restingState, updateWorkspace, type WorkspaceRecord } from "./workspaces.ts";

/** The directory of a workspace's review job: its lock, log and the reviewer's session dir. */
export const reviewDir = (id: string): string => join(factoryHome(), "workspace-reviews", id);

/** The ref that keeps the snapshot of the reviewed worktree alive while its review runs. */
export const reviewSnapshotRef = (id: string): string => `refs/factory/workspace-reviews/${id}`;

export async function dropReviewSnapshot(repo: string, id: string): Promise<void> {
  await git(runCommand, repo, ["update-ref", "-d", reviewSnapshotRef(id)]);
}

export const reviewJob: JobKind<WorkspaceRecord> = {
  name: "workspace review",
  runner: join(import.meta.dirname, "workspace-review-runner.ts"),
  files: (id) => ({ lock: join(reviewDir(id), "runner.lock"), log: join(reviewDir(id), "runner.log") }),
  ids: async () => (await listWorkspaces()).map((record) => record.id),
  read: findWorkspace,
  ended: (record) => record.state !== "reviewing",
  origin: () => null,
};

/** Puts the workspace in state `reviewing` with its review running at once and starts the review job. */
export async function startReview(id: string, env: RunnerEnv): Promise<WorkspaceRecord> {
  const record = await findWorkspace(id);
  requireOpen(record);
  let reviewing = record;
  await mkdir(reviewDir(record.id), { recursive: true });
  await startJob(reviewJob, record.id, {
    env,
    cwd: record.repo,
    declare: async () => {
      const snapshot = await snapshotCommit(runCommand, record.path!, `chore: the worktree of workspace ${short(record.id)} under review`);
      await git(runCommand, record.repo, ["update-ref", reviewSnapshotRef(record.id), snapshot]);
      try {
        reviewing = await updateWorkspace(record.id, (current) => {
          requireOpen(current);
          return { ...current, state: "reviewing", review: { state: "running" } };
        });
      } catch (error) {
        await dropReviewSnapshot(record.repo, record.id);
        throw error;
      }
    },
    discard: async () => {
      await updateWorkspace(record.id, (current) => ({ ...current, state: restingState(current.conflict), review: record.review }));
    },
  });
  return reviewing;
}

function requireOpen(record: WorkspaceRecord): void {
  if (record.state === "open") return;
  throw new FactoryError("refused", `workspace ${short(record.id)} is ${record.state}: only an open workspace is reviewed${record.state === "conflict" ? " (resolve its conflict markers and sync first)" : ""}`);
}

/** Starts an interrupted review of a `reviewing` workspace again; nothing while its job runs. */
export async function resumeReview(record: WorkspaceRecord, env: RunnerEnv): Promise<void> {
  if (record.state !== "reviewing") return;
  if ((await readJob(reviewJob, record.id)).state !== "interrupted") return;
  // Two readers may resume the same review at once: the one that finds the lock taken leaves it to the other.
  await startJob(reviewJob, record.id, { env, cwd: record.repo }).catch((error: unknown) => {
    if (!isBusy(error)) throw error;
  });
}
