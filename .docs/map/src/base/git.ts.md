# `src/base/git.ts`

Thin git facts over the command runner: snapshots, merge-trees, task bases, diffs, worktree state.

Git helpers a factory task needs, all over an injected `Exec`. Includes `git()` (stdout trimmed, throws with output tail), snapshotting a working tree into a tree/commit via a scratch index copy, `mergeTrees`, `taskGit` identity checks (task must run in a linked worktree on its own branch), `taskBase`/`stackBase`, ancestor and rebase-in-progress checks, `treeDiff` (lockfiles last), the changed paths of a working tree against a commit (a task gate's `FACTORY_CHANGED`), `changeId` (patch-id), numstat counts (with a variant that answers null when an object is gone), the files a change adds conflict markers to, the short hashes and subjects of many commits in one spawn, worktree path and btrfs package-snapshot dropping.

Consumes:
- run.ts Exec type
- spawn.ts onPath
- util.ts FactoryError, outputTail

Provides:
- git, localBranches, checkedOutBranch, primaryCheckout, mergeTrees, nulList
- snapshotTree, snapshotCommit, addAllArgs
- taskGit, taskBase, stackBase, targetMoved, isAncestor
- assertCheckoutReady, rebaseInProgress, worktreeChanges, removeUntracked, abortLeftoverRebase
- treeDiff, worktreeChangedPaths, changeId, diffFileCounts, diffFileCountsIfPresent, LOCKFILES, worktreePath, dropPackageSnapshots
- conflictMarkerFiles: the files of base..head whose added lines hold a merge's conflict markers (the merge's guard against landing them)
- commitTitlesIfPresent: short hash (%h) and subject of each given full commit hash, keyed by full hash, one git spawn; commits gone from the repo are left out

Invariants:
- Only removeUntracked writes the checkout's own files or index; staging goes through a scratch index (copied with the original mtime to avoid racy-clean misses)
- removeUntracked never uses -x: ignored files stay
- A task never runs in the repository's main checkout
- git() throws if stdout exceeds 4,000,000 chars
- Changed-path lists (treeDiff, worktreeChangedPaths) use --no-renames: a rename lists both paths, in git's byte-sorted order; worktreeChangedPaths includes untracked-not-ignored files
- diffFileCountsIfPresent swallows only missing-object errors (matched on git's message); every other error is rethrown
- commitTitlesIfPresent needs full hashes (the result is keyed by %H) and skips missing ones via --ignore-missing
- conflictMarkerFiles counts a file only when `git diff --check` reports a marker line in it and the file at head has a line opening a conflict (`<<<<<<<`): a lone `=======` setext underline is no conflict

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/base/run.ts`](run.ts.md)
- [`src/base/spawn.ts`](spawn.ts.md)
- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-gates.ts`](../actions/actions-gates.ts.md)
- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/base/config.ts`](config.ts.md)
- [`src/base/dependency-checkouts.ts`](dependency-checkouts.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/pi/thread-supervisors.ts`](../pi/thread-supervisors.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/release.ts`](../release.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/commit-writer.ts`](../task/commit-writer.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/task/pipeline.ts`](../task/pipeline.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/task-steps.ts`](../task/task-steps.ts.md)
- [`src/task/worktree-sync.ts`](../task/worktree-sync.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/role-figures.ts`](../wave/role-figures.ts.md)
- [`src/wave/wave-cancel.ts`](../wave/wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-fixes.ts`](../wave/wave-fixes.ts.md)
- [`src/wave/wave-process.ts`](../wave/wave-process.ts.md)
- [`src/wave/wave-queue.ts`](../wave/wave-queue.ts.md)
- [`src/wave/wave-retry.ts`](../wave/wave-retry.ts.md)
- [`src/wave/wave-review.ts`](../wave/wave-review.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)
- [`src/workspace/workspace-review.ts`](../workspace/workspace-review.ts.md)
- [`src/workspace/workspace-sync.ts`](../workspace/workspace-sync.ts.md)
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`git`](#interface-git) | function | ×39 | ×172 | Stdout of `git &lt;args>` in `cwd`, trimmed. Throws with the end of the output when git fails. | `src/base/git.ts:25-32` |
| [`primaryCheckout`](#interface-primaryCheckout) | function | ×9 | ×14 | Primary checkout of the repository `cwd` belongs to, and its git directory (where the merge lock lives). | `src/base/git.ts:66-69` |
| [`nulList`](#interface-nulList) | function | ×8 | ×13 |  | `src/base/git.ts:51-53` |
| [`mergeTrees`](#interface-mergeTrees) | function | ×7 | ×10 | `git merge-tree --write-tree` of `theirs` onto `ours` from `base`: the tree and the conflicting paths. | `src/base/git.ts:56-61` |
| [`snapshotCommit`](#interface-snapshotCommit) | function | ×7 | ×7 | The working tree of `root` (`snapshotTree`) as a commit on HEAD; no branch, index or file is touched. | `src/base/git.ts:104-108` |
| [`taskBase`](#interface-taskBase) | function | ×6 | ×12 | The commit the task's own change sits on: its stack commit, else the merge base of HEAD and its target branch. What is… | `src/base/git.ts:155-157` |
| [`treeDiff`](#interface-treeDiff) | function | ×6 | ×6 | The tree `tree` (`snapshotTree`: untracked files included) against `base`. `LOCKFILES` go last in the patch. | `src/base/git.ts:217-229` |
| [`TaskDiff`](#interface-TaskDiff) | interface | ×5 | ×7 |  | `src/base/git.ts:207-214` |
| [`snapshotTree`](#interface-snapshotTree) | function | ×5 | ×8 | Tree id of the working tree of `root` as it is now: tracked and untracked files, ignored ones left out. Staged in a… | `src/base/git.ts:84-101` |
| [`checkedOutBranch`](#interface-checkedOutBranch) | function | ×4 | ×4 | The short name of the branch checked out in `cwd`: a linked worktree answers its own. | `src/base/git.ts:44-49` |
| [`isAncestor`](#interface-isAncestor) | function | ×4 | ×5 | Whether `ancestor` is an ancestor of (or is) `commit`. Throws when git fails otherwise. | `src/base/git.ts:129-133` |
| [`abortLeftoverRebase`](#interface-abortLeftoverRebase) | function | ×3 | ×4 | Aborts a rebase that a killed merge left behind in `root`. `exec` must be one a cancel does not stop. | `src/base/git.ts:202-205` |
| [`conflictMarkerFiles`](#interface-conflictMarkerFiles) | function | ×3 | ×3 | The files of `base..head` whose added lines hold a merge's conflict markers, sorted: `git diff --check` reports a… | `src/base/git.ts:248-259` |
| [`dropPackageSnapshots`](#interface-dropPackageSnapshots) | function | ×3 | ×3 | Deletes the package snapshots of the worktree `path` (btrfs subvolumes, `agent-subvol` when on PATH), for a caller that… | `src/base/git.ts:320-322` |
| [`stackBase`](#interface-stackBase) | function | ×3 | ×5 | The stack commit the task started on (`baseSha`): set while HEAD still descends from it and it is not on the target,… | `src/base/git.ts:141-149` |
| [`worktreePath`](#interface-worktreePath) | function | ×3 | ×3 | Where a worktree named `name` of `repo` lies when `agent-worktree` does not choose. | `src/base/git.ts:325-327` |
| [`LOCKFILES`](#interface-LOCKFILES) | constant | ×2 | ×2 | Lockfiles: their bodies are noise in a review and go last in a patch. A change to one makes a merge run… | `src/base/git.ts:22` |
| [`assertCheckoutReady`](#interface-assertCheckoutReady) | function | ×2 | ×4 | Throws unless `root` is on `branch` with no merge, cherry-pick, revert or rebase in progress. | `src/base/git.ts:173-179` |
| [`rebaseInProgress`](#interface-rebaseInProgress) | function | ×2 | ×4 | The conflicting (unmerged) files of a rebase in progress in `root`, or null when no rebase is in progress. | `src/base/git.ts:182-186` |
| [`worktreeChangedPaths`](#interface-worktreeChangedPaths) | function | ×2 | ×2 | The paths that differ between `base` and the working tree of `root` (`snapshotTree`: untracked files included). | `src/base/git.ts:237-239` |
| [`worktreeChanges`](#interface-worktreeChanges) | function | ×2 | ×6 | True when tracked files in `root` differ from HEAD, staged or not; with `untracked`, also untracked files that are not… | `src/base/git.ts:192-194` |
| [`addAllArgs`](#interface-addAllArgs) | function | ×1 | ×1 | `git add -A` arguments that leave out untracked nested repositories: one without a commit makes `add` fail, one with a… | `src/base/git.ts:75-78` |
| [`changeId`](#interface-changeId) | function | ×1 | ×1 | The patch id of `tree` against `base` (`git patch-id --stable`): the same for the same change whatever `base` is, so a… | `src/base/git.ts:265-270` |
| [`commitTitlesIfPresent`](#interface-commitTitlesIfPresent) | function | ×1 | ×1 | The short hash and subject line of each of `commits` (full hashes) still in the repository, by full hash: one git spawn. | `src/base/git.ts:306-314` |
| [`diffFileCounts`](#interface-diffFileCounts) | function | ×1 | ×2 | Added and removed lines per changed path of `tree` against `base`, no renames. | `src/base/git.ts:280-286` |
| [`diffFileCountsIfPresent`](#interface-diffFileCountsIfPresent) | function | ×1 | ×2 | `diffFileCounts`, or null when `base` or `tree` is no longer in the repository. | `src/base/git.ts:301-303` |
| [`localBranches`](#interface-localBranches) | function | ×1 | ×1 | The names of the repository's local branches. | `src/base/git.ts:35-38` |
| [`removeUntracked`](#interface-removeUntracked) | function | ×1 | ×1 | Deletes the untracked files of `root` that are not ignored. Never `-x`: ignored files (caches, deps) stay. | `src/base/git.ts:197-199` |
| [`targetMoved`](#interface-targetMoved) | function | ×1 | ×3 | Whether the target branch holds commits the task branch does not build on yet. | `src/base/git.ts:160-162` |
| [`taskGit`](#interface-taskGit) | function | ×1 | ×1 | The task's git identity. Throws when `cwd` is not the root of a linked git worktree on a branch with at least one… | `src/base/git.ts:115-126` |
| [`FileCounts`](#interface-FileCounts) | interface | ×0 | ×0 |  | `src/base/git.ts:272-277` |
| [`TaskGit`](#interface-TaskGit) | type | ×0 | ×0 |  | `src/base/git.ts:63` |

<a id="interface-git"></a>

**`git`** · `src/base/git.ts:25-32` · function · ×39 files · ×172 uses

```ts
export async function git(exec: Exec, cwd: string, args: string[], env?: Record<string, string>): Promise<string>
```

Stdout of `git <args>` in `cwd`, trimmed. Throws with the end of the output when git fails.

<a id="interface-primaryCheckout"></a>

**`primaryCheckout`** · `src/base/git.ts:66-69` · function · ×9 files · ×14 uses

```ts
export async function primaryCheckout(exec: Exec, cwd: string): Promise<{ primary: string; gitDir: string }>
```

Primary checkout of the repository `cwd` belongs to, and its git directory (where the merge lock lives).

<a id="interface-nulList"></a>

**`nulList`** · `src/base/git.ts:51-53` · function · ×8 files · ×13 uses

```ts
export function nulList(text: string): string[]
```

<a id="interface-mergeTrees"></a>

**`mergeTrees`** · `src/base/git.ts:56-61` · function · ×7 files · ×10 uses

```ts
export async function mergeTrees(exec: Exec, cwd: string, base: string, ours: string, theirs: string): Promise<{ tree: string; conflicts: string[] }>
```

`git merge-tree --write-tree` of `theirs` onto `ours` from `base`: the tree and the conflicting paths.

<a id="interface-snapshotCommit"></a>

**`snapshotCommit`** · `src/base/git.ts:104-108` · function · ×7 files · ×7 uses

```ts
export async function snapshotCommit(exec: Exec, root: string, message: string): Promise<string>
```

The working tree of `root` (`snapshotTree`) as a commit on HEAD; no branch, index or file is touched.

<a id="interface-taskBase"></a>

**`taskBase`** · `src/base/git.ts:155-157` · function · ×6 files · ×12 uses

```ts
export async function taskBase(exec: Exec, root: string, task: TaskBaseInput, head = "HEAD"): Promise<string>
```

The commit the task's own change sits on: its stack commit, else the merge base of HEAD and its target branch. What
is in it is not the task's. The diff is taken against it, and `factory.yaml` and the role prompts are read from it.

<a id="interface-treeDiff"></a>

**`treeDiff`** · `src/base/git.ts:217-229` · function · ×6 files · ×6 uses

```ts
export async function treeDiff(exec: Exec, root: string, base: string, tree: string): Promise<TaskDiff>
```

The tree `tree` (`snapshotTree`: untracked files included) against `base`. `LOCKFILES` go last in the patch.

<a id="interface-TaskDiff"></a>

**`TaskDiff`** · `src/base/git.ts:207-214` · interface · ×5 files · ×7 uses

```ts
export interface TaskDiff
```

<a id="interface-snapshotTree"></a>

**`snapshotTree`** · `src/base/git.ts:84-101` · function · ×5 files · ×8 uses

```ts
export async function snapshotTree(exec: Exec, root: string): Promise<string>
```

Tree id of the working tree of `root` as it is now: tracked and untracked files, ignored ones left out. Staged in a
scratch copy of its index: the checkout's own index stays as it is.

<a id="interface-checkedOutBranch"></a>

**`checkedOutBranch`** · `src/base/git.ts:44-49` · function · ×4 files · ×4 uses

```ts
export async function checkedOutBranch(exec: Exec, cwd: string | undefined): Promise<string>
```

The short name of the branch checked out in `cwd`: a linked worktree answers its own.

<a id="interface-isAncestor"></a>

**`isAncestor`** · `src/base/git.ts:129-133` · function · ×4 files · ×5 uses

```ts
export async function isAncestor(exec: Exec, root: string, ancestor: string, commit: string): Promise<boolean>
```

Whether `ancestor` is an ancestor of (or is) `commit`. Throws when git fails otherwise.

<a id="interface-abortLeftoverRebase"></a>

**`abortLeftoverRebase`** · `src/base/git.ts:202-205` · function · ×3 files · ×4 uses

```ts
export async function abortLeftoverRebase(exec: Exec, root: string): Promise<void>
```

Aborts a rebase that a killed merge left behind in `root`. `exec` must be one a cancel does not stop.

<a id="interface-conflictMarkerFiles"></a>

**`conflictMarkerFiles`** · `src/base/git.ts:248-259` · function · ×3 files · ×3 uses

```ts
export async function conflictMarkerFiles(exec: Exec, root: string, base: string, head: string): Promise<string[]>
```

The files of `base..head` whose added lines hold a merge's conflict markers, sorted: `git diff --check` reports a
marker line and the file at `head` opens a conflict (`<<<<<<<`). A lone `=======` (a setext heading) is no conflict.

<a id="interface-dropPackageSnapshots"></a>

**`dropPackageSnapshots`** · `src/base/git.ts:320-322` · function · ×3 files · ×3 uses

```ts
export async function dropPackageSnapshots(exec: Exec, path: string): Promise<void>
```

Deletes the package snapshots of the worktree `path` (btrfs subvolumes, `agent-subvol` when on PATH), for a caller
that removes the worktree next: one call each, where `git worktree remove` deletes every file of them.

<a id="interface-stackBase"></a>

**`stackBase`** · `src/base/git.ts:141-149` · function · ×3 files · ×5 uses

```ts
export async function stackBase(exec: Exec, root: string, task: TaskBaseInput, head = "HEAD"): Promise<string | null>
```

The stack commit the task started on (`baseSha`): set while HEAD still descends from it and it is not on the target,
i.e. it holds predecessors' changes that are not the task's. Null otherwise, also once rebased off it or pruned.

<a id="interface-worktreePath"></a>

**`worktreePath`** · `src/base/git.ts:325-327` · function · ×3 files · ×3 uses

```ts
export function worktreePath(repo: string, name: string): string
```

Where a worktree named `name` of `repo` lies when `agent-worktree` does not choose.

<a id="interface-LOCKFILES"></a>

**`LOCKFILES`** · `src/base/git.ts:22` · constant · ×2 files · ×2 uses

```ts
export const LOCKFILES
```

Lockfiles: their bodies are noise in a review and go last in a patch. A change to one makes a merge run `hooks.after_merge`.

<a id="interface-assertCheckoutReady"></a>

**`assertCheckoutReady`** · `src/base/git.ts:173-179` · function · ×2 files · ×4 uses

```ts
export async function assertCheckoutReady(exec: Exec, root: string, branch: string): Promise<void>
```

Throws unless `root` is on `branch` with no merge, cherry-pick, revert or rebase in progress.

<a id="interface-rebaseInProgress"></a>

**`rebaseInProgress`** · `src/base/git.ts:182-186` · function · ×2 files · ×4 uses

```ts
export async function rebaseInProgress(exec: Exec, root: string): Promise<string[] | null>
```

The conflicting (unmerged) files of a rebase in progress in `root`, or null when no rebase is in progress.

<a id="interface-worktreeChangedPaths"></a>

**`worktreeChangedPaths`** · `src/base/git.ts:237-239` · function · ×2 files · ×2 uses

```ts
export async function worktreeChangedPaths(exec: Exec, root: string, base: string): Promise<string[]>
```

The paths that differ between `base` and the working tree of `root` (`snapshotTree`: untracked files included).

<a id="interface-worktreeChanges"></a>

**`worktreeChanges`** · `src/base/git.ts:192-194` · function · ×2 files · ×6 uses

```ts
export async function worktreeChanges(exec: Exec, root: string, untracked: boolean): Promise<boolean>
```

True when tracked files in `root` differ from HEAD, staged or not; with `untracked`, also untracked files that are not
ignored (explicit: porcelain follows `status.showUntrackedFiles` and `git clean` does not).

<a id="interface-addAllArgs"></a>

**`addAllArgs`** · `src/base/git.ts:75-78` · function · ×1 files · ×1 uses

```ts
export async function addAllArgs(exec: Exec, root: string, env?: Record<string, string>): Promise<string[]>
```

`git add -A` arguments that leave out untracked nested repositories: one without a commit makes `add` fail, one
with a commit would be staged as a gitlink. Git lists both with a trailing slash.

<a id="interface-changeId"></a>

**`changeId`** · `src/base/git.ts:265-270` · function · ×1 files · ×1 uses

```ts
export async function changeId(exec: Exec, root: string, base: string, tree: string): Promise<string>
```

The patch id of `tree` against `base` (`git patch-id --stable`): the same for the same change whatever `base` is,
so a rebase without conflict keeps it.

<a id="interface-commitTitlesIfPresent"></a>

**`commitTitlesIfPresent`** · `src/base/git.ts:306-314` · function · ×1 files · ×1 uses

```ts
export async function commitTitlesIfPresent(exec: Exec, root: string, commits: readonly string[]): Promise<Map<string, { hash: string; title: string }>>
```

The short hash and subject line of each of `commits` (full hashes) still in the repository, by full hash: one git spawn.

<a id="interface-diffFileCounts"></a>

**`diffFileCounts`** · `src/base/git.ts:280-286` · function · ×1 files · ×2 uses

```ts
export async function diffFileCounts(exec: Exec, root: string, base: string, tree: string): Promise<FileCounts[]>
```

Added and removed lines per changed path of `tree` against `base`, no renames.

<a id="interface-diffFileCountsIfPresent"></a>

**`diffFileCountsIfPresent`** · `src/base/git.ts:301-303` · function · ×1 files · ×2 uses

```ts
export async function diffFileCountsIfPresent(exec: Exec, root: string, base: string, tree: string): Promise<FileCounts[] | null>
```

`diffFileCounts`, or null when `base` or `tree` is no longer in the repository.

<a id="interface-localBranches"></a>

**`localBranches`** · `src/base/git.ts:35-38` · function · ×1 files · ×1 uses

```ts
export async function localBranches(exec: Exec, cwd: string): Promise<string[]>
```

The names of the repository's local branches.

<a id="interface-removeUntracked"></a>

**`removeUntracked`** · `src/base/git.ts:197-199` · function · ×1 files · ×1 uses

```ts
export async function removeUntracked(exec: Exec, root: string): Promise<void>
```

Deletes the untracked files of `root` that are not ignored. Never `-x`: ignored files (caches, deps) stay.

<a id="interface-targetMoved"></a>

**`targetMoved`** · `src/base/git.ts:160-162` · function · ×1 files · ×3 uses

```ts
export async function targetMoved(exec: Exec, root: string, task: Pick<TaskGit, "mainBranch">): Promise<boolean>
```

Whether the target branch holds commits the task branch does not build on yet.

<a id="interface-taskGit"></a>

**`taskGit`** · `src/base/git.ts:115-126` · function · ×1 files · ×1 uses

```ts
export async function taskGit(exec: Exec, cwd: string, target: string): Promise<TaskGit>
```

The task's git identity. Throws when `cwd` is not the root of a linked git worktree on a branch with at least one
commit, or the branch it merges into (`target`, `settings.branch`) does not exist. A task never runs in the
repository's main checkout: that tree is the user's.

<a id="interface-FileCounts"></a>

**`FileCounts`** · `src/base/git.ts:272-277` · interface · ×0 files · ×0 uses

```ts
export interface FileCounts
```

<a id="interface-TaskGit"></a>

**`TaskGit`** · `src/base/git.ts:63` · type · ×0 files · ×0 uses

```ts
export type TaskGit
```
