/**
 * The workspaces namespace (contract `workspaces`): an outside agent's long-lived worktree, opened, read, synced,
 * landed, reviewed and released over the CLI and the supervisor's `factory` tool.
 * - Every call naming a workspace moves its `lastActiveAt` first; open and list first release the idle ones
 * - A `landing` or `reviewing` record read by get or list has its job resumed first (`resumeLand`, `resumeReview`):
 *   that is how a job survives a restart
 * - The steps live in `src/workspace/`: the record and its open and release in `workspaces.ts`, one module per job
 */
import { opt, str } from "@earendil-works/pi-schema";
import { ANSWER_VERSIONS, type WorkspacesListAnswer } from "../answers.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { short } from "../base/util.ts";
import { workspaceCard, workspaceSyncCard, workspacesCard } from "../views/cards.ts";
import { resumeLand, startLand } from "../workspace/workspace-land.ts";
import { resumeReview, startReview } from "../workspace/workspace-review.ts";
import { syncWorkspace } from "../workspace/workspace-sync.ts";
import {
  findWorkspace,
  listWorkspaces,
  openWorkspace,
  releaseIdleWorkspaces,
  releaseWorkspace,
  updateWorkspace,
  workspaceView,
  type WorkspaceRecord,
} from "../workspace/workspaces.ts";
import { action, namespace, primaryOf, REPO } from "./action.ts";

const WORKSPACE_ID = str({ description: "The workspace id or a unique prefix of it" });
const OWNER = str({ description: "An opaque handle of the caller (e.g. a thread id); the factory never interprets it" });

/** The workspace `id` names, its `lastActiveAt` moved to now. */
async function touchWorkspace(id: string): Promise<WorkspaceRecord> {
  const { id: exactId } = await findWorkspace(id);
  return updateWorkspace(exactId, (record) => ({ ...record, lastActiveAt: new Date().toISOString() }));
}

/** Starts the interrupted job of a `landing` or `reviewing` record again; nothing for any other. */
async function resumeJob(record: WorkspaceRecord, env: RunnerEnv): Promise<void> {
  if (record.state === "landing") await resumeLand(record, env);
  if (record.state === "reviewing") await resumeReview(record, env);
}

export const WORKSPACES = namespace({
  name: "workspaces",
  toolBlurb:
    "A workspace is a long-lived worktree an outside agent works in: workspaces.sync brings its target in at the agent's turn boundary, workspaces.land lands it through the gates.",
  actions: {
    "workspaces.open": action({
      summary: "Open a workspace: a worktree on a branch forked from the repository's default branch, in a pi-slot of its own",
      help: [
        "- `repo`: a path inside a repository registered with repos.add; `owner`: an opaque handle the factory only stores and filters by",
        "- Answers the WorkspaceView in state open; its `path` is the worktree the outside agent works in",
        "- First releases every workspace idle longer than its repository's workspaceIdleDays, its open work committed to its branch",
        "- not_found: the repository is not registered; busy: no free pi-slot within the machine's cap (open again later)",
      ].join("\n"),
      params: { repo: REPO, title: str({ description: "A short title of the workspace's work" }), owner: opt(OWNER) },
      mutates: true,
      run: async (params, { cwd }) => {
        const repo = await primaryOf(params.repo, cwd);
        await releaseIdleWorkspaces();
        return workspaceView(await openWorkspace({ repo, title: params.title, owner: params.owner }));
      },
      view: (workspace) => workspaceCard(workspace, `workspace ${short(workspace.id)} opened`),
    }),
    "workspaces.get": action({
      summary: "Show one workspace",
      help: "- Answers its WorkspaceView; a land or review interrupted by a restart starts again first",
      params: { id: WORKSPACE_ID },
      mutates: false,
      run: async (params, { env }) => {
        const record = await touchWorkspace(params.id);
        await resumeJob(record, env ?? process.env);
        return workspaceView(await findWorkspace(record.id));
      },
      view: (workspace) => workspaceCard(workspace, `workspace ${short(workspace.id)} ${workspace.state}`),
    }),
    "workspaces.list": action({
      summary: "List the workspaces that hold a worktree, all or a repository's or an owner's",
      help: [
        "- Answers `{version, workspaces}`: released and landed workspaces left out; `version` is workspaces.get's",
        "- First releases every workspace idle longer than its repository's workspaceIdleDays, its open work committed to its branch",
      ].join("\n"),
      params: { repo: opt(REPO), owner: opt(OWNER) },
      mutates: false,
      run: async (params, { cwd, env }): Promise<WorkspacesListAnswer> => {
        const repo = params.repo === undefined ? undefined : await primaryOf(params.repo, cwd);
        await releaseIdleWorkspaces();
        const records = await listWorkspaces({ repo, owner: params.owner });
        for (const record of records) await resumeJob(record, env ?? process.env);
        const workspaces = await Promise.all(records.map(async (record) => workspaceView(await findWorkspace(record.id))));
        return { version: ANSWER_VERSIONS["workspaces.get"], workspaces };
      },
      view: (answer) => workspacesCard(answer),
    }),
    "workspaces.sync": action({
      summary: "Merge the target's green commits into the workspace's worktree",
      help: [
        "- Call it at the agent's turn boundary, never while its tool runs: the factory never touches the worktree on its own",
        "- A merge, never a rebase; uncommitted work kept; a file both sides changed holds conflict markers, listed in `conflict` (state conflict)",
        "- Answers `{merged, base, conflict, reinstalled}`: reinstalled, the package directories whose lockfile changed",
        "- Refused for a released or landing workspace",
      ].join("\n"),
      params: { id: WORKSPACE_ID },
      mutates: true,
      run: async (params, { env }) => syncWorkspace((await touchWorkspace(params.id)).id, env ?? process.env),
      view: (sync, params) => workspaceSyncCard(sync, params.id),
    }),
    "workspaces.land": action({
      summary: "Land the workspace's work on its target: commit, sync, gates, one fast-forward, after_land, then release",
      help: [
        "- Answers the WorkspaceView in state landing at once; tasks.wait {workspaces} waits for the outcome in `lastLand`",
        "- Landed: state landed and the workspace released; refused: state open again, the worktree as before, `lastLand.reason` conflict, gates, empty, moved or failed with its detail",
        "- Refused unless the workspace is open",
      ].join("\n"),
      params: { id: WORKSPACE_ID },
      mutates: true,
      run: async (params, { env }) => workspaceView(await startLand((await touchWorkspace(params.id)).id, env ?? process.env)),
      view: (workspace) => workspaceCard(workspace, `workspace ${short(workspace.id)} lands`),
    }),
    "workspaces.review": action({
      summary: "Have the factory reviewer judge the workspace's diff against its base",
      help: [
        "- Answers the WorkspaceView with review.state running at once; the verdict and findings appear in `review` (tasks.wait {workspaces})",
        "- Read-only: the reviewer never edits the worktree",
      ].join("\n"),
      params: { id: WORKSPACE_ID },
      mutates: true,
      run: async (params, { env }) => workspaceView(await startReview((await touchWorkspace(params.id)).id, env ?? process.env)),
      view: (workspace) => workspaceCard(workspace, `workspace ${short(workspace.id)} under review`),
    }),
    "workspaces.release": action({
      summary: "Release a workspace: its open work committed to its branch, its pi-slot freed",
      help: [
        "- The branch is kept while it holds commits its target lacks; idempotent: a released workspace answers the same",
        "- Answers the WorkspaceView in state released (landed for one that landed), path null",
        "- Refused while it lands",
      ].join("\n"),
      params: { id: WORKSPACE_ID },
      mutates: true,
      run: async (params) => workspaceView(await releaseWorkspace((await touchWorkspace(params.id)).id)),
      view: (workspace) => workspaceCard(workspace, `workspace ${short(workspace.id)} ${workspace.state}`),
    }),
  },
});
