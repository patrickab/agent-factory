# `src/task/merge.ts`

The merge step of a task or wave: commit, bring the target in, merge gates, guarded move of the target branch.

`mergeTask` (never throws) commits and squashes the branch, integrates the target (rebase; a merge commit when the branch has its own merges or `keepCommits` is set; stack-rebase), checks stale notes and conflict markers, queues in a one-slot merge pool under the git common dir, runs merge gates, renders the module map into a landing on the repository's target, then `moveBranch` runs `move-target.sh` under the merge lock; retries from the rebase up to 3 times when the target moved. Also rebase/commit/squash helpers, `squashCommit` for a wave's one-commit landing, `commitRestingWork`, `saveDeadTaskWork` (run by the pi-slot pool for a dead task holder).

Consumes:
- git helpers (base/git.ts, incl. conflictMarkerFiles), config and gates (task/gates.ts), map-gaps staleNotes
- repo-map renderMap, isRenderedPath, repoStoreName
- pool.ts merge queue, pi-slots types
- move-target.sh
- tasks.ts readTask, session-inbox sessionEntries, state rebuild
- recordRunFact (base/run-facts.ts)

Provides:
- mergeTask, MergeInput, MergeResult, MergeOutcome, FailedGateRun
- MergeResult conflict_markers: the change's added lines hold a merge's conflict markers in `files`; nothing moved
- MergeResult failed.checkoutCollides: the files of the target checkout's uncommitted changes that refused the move (CHECKOUT_RESET_EXIT); a plan landing waits on it, other callers ignore it
- MergeResult failed.movedEveryAttempt: the target moved on each of the MERGE_ATTEMPTS; a workspace's land reports it as `moved`
- MergeRecord: a gate record plus taskId; required on every MergeInput
- MergeInput.keepCommits: set by a plan's landing so a moved target is merged in, never rebased onto, and the map render is a child commit, keeping every branch commit reachable from the target
- MergeInput.renderFailed: set by a landing on the repository's target (plan landing, task outside a wave, workspace) to render the module map into the landing; called with why a render failed
- MergeInput.ignoreStaleNotes: set by a workspace's land (its outside agent has no map tools), skips the stale-notes refusal
- moveBranch, TARGET_MOVED_EXIT, CHECKOUT_RESET_EXIT, MERGE_ATTEMPTS
- prepareTaskBranch, rebaseWorktree, mergeCommit, squashCommit, squashSubjects, commitRestingWork, saveDeadTaskWork

Invariants:
- Only a commit rebased onto the target that passed the gates is moved; the target only fast-forwards
- No change whose added lines hold conflict markers lands, for every caller (asIs too): checked after each rebase, before the merge gates
- The module map is rendered after the merge gates passed and before the move, checked out in the worktree with `reset --keep`; the branch's tip is the landed commit
- With keepCommits (plan landing) the render is a child commit of the gated tip (message `docs: render the module map`), so a tip another repository pinned stays reachable; else it replaces the tip by a commit of the rendered tree with the tip's parents, author and message
- The render adds only rendered pages, so its commit runs no gate again
- A render is dropped again (reset to the unrendered commit) before a retry's rebase and on any end but a landing, so no `.docs` render stays on an unlanded branch
- A failed render lands the commit without it and is told through renderFailed, never fails the merge
- A cancel ends the wait for the merge lock or queue, never the update itself
- The `intent` callback fires right before the irreversible step and is awaited, so a durable write of it precedes the move and a resume can tell whether it landed
- No git step leaves a checkout half merged: unappliable uncommitted changes reset the checkout with changes restored
- An `asIs` branch (wave) must have a clean worktree before and after the gates, else `dirty`
- Factory commits use --no-verify --no-gpg-sign
- A branch with merge commits of its own, or merged with `keepCommits`, gets the target merged in (first parent the branch tip), never rebased; a stack commit always rebases
- A landed merge records one merge fact only when recordAs names a task and taskId (wave, plan and workspace landings pass null)
- The changed files (MergeData.files count, factory.yaml and lockfile checks) and the merge fact's per-file lines come from one `git diff --numstat --no-renames -z`: a rename counts as two paths, a binary file's counts are null

Facts:
- Merge queue dir `factory-merge-pool` is named apart from older releases'
- after_merge hooks run only when the target moved in the primary checkout and a lockfile changed, under the merge lock via flock -o
- The rendered tree is built on a scratch index in a temp dir; committed `.docs` pages the render no longer writes are removed

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/pool/pool.ts`](../pool/pool.ts.md)
- [`src/task/commitmsg.ts`](commitmsg.ts.md)
- [`src/task/gates.ts`](gates.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/map-gaps.ts`](map-gaps.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)

## Imported by

- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/task/pipeline.ts`](pipeline.ts.md)
- [`src/task/runner.ts`](runner.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/wave-process.ts`](../wave/wave-process.ts.md)
- [`src/wave/wave-review.ts`](../wave/wave-review.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`saveDeadTaskWork`](#interface-saveDeadTaskWork) | function | ×9 | ×9 | Commits a dead task holder's work on its branch (contract task-branch) before the pool resets or removes its folder. A… | `src/task/merge.ts:202-217` |
| [`mergeTask`](#interface-mergeTask) | function | ×4 | ×4 |  | `src/task/merge.ts:650-657` |
| [`FailedGateRun`](#interface-FailedGateRun) | type | ×2 | ×2 | The gate run of a failed merge gate: its `failing` step is set. | `src/task/merge.ts:144` |
| [`MergeResult`](#interface-MergeResult) | type | ×2 | ×2 | How a merge ended. `merged`: the main branch is at the task's commit (`merge.ok`). `failed`: nothing was merged, the… | `src/task/merge.ts:157-164` |
| [`MergedTask`](#interface-MergedTask) | type | ×2 | ×2 | A task as `mergeTask` takes it, also a wave or a plan landing: its agents play no part in a merge. | `src/task/merge.ts:66` |
| [`moveBranch`](#interface-moveBranch) | function | ×2 | ×2 | Moves `branch` to `commit` under the merge lock (`MOVE_TARGET_SCRIPT`); exit `TARGET_MOVED_EXIT` when the branch moved… | `src/task/merge.ts:633-648` |
| [`rebaseWorktree`](#interface-rebaseWorktree) | function | ×2 | ×2 | Rebases the branch of `root` onto `mainBranch`. A conflicting rebase is aborted with `cleanup` and its conflicting… | `src/task/merge.ts:224-246` |
| [`CHECKOUT_RESET_EXIT`](#interface-CHECKOUT_RESET_EXIT) | constant | ×1 | ×1 | Exit code of `move-target.sh` when the checkout's uncommitted changes did not apply back: it was reset, nothing moved. | `src/task/merge.ts:81` |
| [`MERGE_ATTEMPTS`](#interface-MERGE_ATTEMPTS) | constant | ×1 | ×1 | How often a merge rebases again after the main branch moved during its merge gates. | `src/task/merge.ts:83` |
| [`MergeOutcome`](#interface-MergeOutcome) | interface | ×1 | ×1 |  | `src/task/merge.ts:166-169` |
| [`MergeRecord`](#interface-MergeRecord) | type | ×1 | ×2 | Whose merge it is: its gate runs' record, and the task's id for its merge fact (null: no merge fact, a wave or plan… | `src/task/merge.ts:88` |
| [`SquashLanding`](#interface-SquashLanding) | interface | ×1 | ×1 |  | `src/task/merge.ts:136-141` |
| [`TARGET_MOVED_EXIT`](#interface-TARGET_MOVED_EXIT) | constant | ×1 | ×1 | Exit code of `move-target.sh` when the branch moved past the base of the commit it was to move to: read again and retry. | `src/task/merge.ts:79` |
| [`commitRestingWork`](#interface-commitRestingWork) | function | ×1 | ×1 | Commits a stopped task's work in `root` on its branch, but its protected paths. Null when committed or nothing to… | `src/task/merge.ts:187-196` |
| [`mergeCommit`](#interface-mergeCommit) | function | ×1 | ×1 | The commit merging `theirs` into `ours` (first parent `ours`), built without a worktree; null with the conflicting… | `src/task/merge.ts:249-254` |
| [`prepareTaskBranch`](#interface-prepareTaskBranch) | function | ×1 | ×1 | Commits the task's worktree (`commitWorktree`) and squashes its branch onto its base (`squashOntoBase`). | `src/task/merge.ts:178-181` |
| [`squashSubjects`](#interface-squashSubjects) | function | ×1 | ×1 | The subjects a squash lists: `onto..head` oldest first, without merges and stack commits (a conflict task's replaced… | `src/task/merge.ts:331-334` |
| [`MergeInput`](#interface-MergeInput) | interface | ×0 | ×0 |  | `src/task/merge.ts:90-134` |
| [`squashCommit`](#interface-squashCommit) | function | ×0 | ×0 | The commit a squash lands for the gated `head` on `onto` (`MergeInput.squash`): `ref` set to `head`, then one commit of… | `src/task/merge.ts:341-355` |

<a id="interface-saveDeadTaskWork"></a>

**`saveDeadTaskWork`** · `src/task/merge.ts:202-217` · function · ×9 files · ×9 uses

```ts
export async function saveDeadTaskWork(slot: PiSlot, deadHolder: SlotOwner): Promise<void>
```

Commits a dead task holder's work on its branch (contract task-branch) before the pool resets or removes its folder.
A missing task, session or entry, or a checkout not ready, is logged and the changes stay uncommitted.

<a id="interface-mergeTask"></a>

**`mergeTask`** · `src/task/merge.ts:650-657` · function · ×4 files · ×4 uses

```ts
export async function mergeTask(input: MergeInput): Promise<MergeOutcome>
```

<a id="interface-FailedGateRun"></a>

**`FailedGateRun`** · `src/task/merge.ts:144` · type · ×2 files · ×2 uses

```ts
export type FailedGateRun
```

The gate run of a failed merge gate: its `failing` step is set.

<a id="interface-MergeResult"></a>

**`MergeResult`** · `src/task/merge.ts:157-164` · type · ×2 files · ×2 uses

```ts
export type MergeResult
```

How a merge ended. `merged`: the main branch is at the task's commit (`merge.ok`). `failed`: nothing was merged, the
`factory-merge` data says why. `conflict`: bringing the main branch in (`integrateTarget`) conflicted on `files` and was aborted.
`gate_failed`: a merge gate failed on the rebased branch. `stale_notes`: files of the rebased change whose note is
stale (`staleNotes`), never for an `asIs` branch. `dirty`: an `asIs` worktree held more than HEAD's
tree before its merge, or its tracked files differ from HEAD after its merge gates, which then passed on a tree the
target would not get. Nothing was merged after any of these. A `failed` move that collided with the target checkout's
uncommitted changes names their files (`checkoutCollides`); that checkout is as it was. One whose target moved on each
attempt is marked `movedEveryAttempt`. `conflict_markers`: the
change's added lines hold a merge's conflict markers in `files`.

<a id="interface-MergedTask"></a>

**`MergedTask`** · `src/task/merge.ts:66` · type · ×2 files · ×2 uses

```ts
export type MergedTask
```

A task as `mergeTask` takes it, also a wave or a plan landing: its agents play no part in a merge.

<a id="interface-moveBranch"></a>

**`moveBranch`** · `src/task/merge.ts:633-648` · function · ×2 files · ×2 uses

```ts
export async function moveBranch(move: BranchMove): Promise<CommandResult>
```

Moves `branch` to `commit` under the merge lock (`MOVE_TARGET_SCRIPT`); exit `TARGET_MOVED_EXIT` when the branch
moved meanwhile, `CHECKOUT_RESET_EXIT` when its checkout's uncommitted changes conflict with it, nothing moved. Each
try takes the lock or gives up at once. The update is not killed by a cancel: a fast-forward cut in half leaves the
branch's checkout partly updated. The wait between tries is, and a lock that stays taken ends in a timeout.

<a id="interface-rebaseWorktree"></a>

**`rebaseWorktree`** · `src/task/merge.ts:224-246` · function · ×2 files · ×2 uses

```ts
export async function rebaseWorktree(exec: Exec, cleanup: Exec, root: string, mainBranch: string, stack: string | null = null): Promise<string[] | null>
```

Rebases the branch of `root` onto `mainBranch`. A conflicting rebase is aborted with `cleanup` and its conflicting
files returned, else null. Any other failure throws. `--autostash` carries what is not committed (protected paths)
over the rebase; when it does not apply back, the branch is reset to its commit before with them restored, and throws.

<a id="interface-CHECKOUT_RESET_EXIT"></a>

**`CHECKOUT_RESET_EXIT`** · `src/task/merge.ts:81` · constant · ×1 files · ×1 uses

```ts
export const CHECKOUT_RESET_EXIT
```

Exit code of `move-target.sh` when the checkout's uncommitted changes did not apply back: it was reset, nothing moved.

<a id="interface-MERGE_ATTEMPTS"></a>

**`MERGE_ATTEMPTS`** · `src/task/merge.ts:83` · constant · ×1 files · ×1 uses

```ts
export const MERGE_ATTEMPTS
```

How often a merge rebases again after the main branch moved during its merge gates.

<a id="interface-MergeOutcome"></a>

**`MergeOutcome`** · `src/task/merge.ts:166-169` · interface · ×1 files · ×1 uses

```ts
export interface MergeOutcome
```

<a id="interface-MergeRecord"></a>

**`MergeRecord`** · `src/task/merge.ts:88` · type · ×1 files · ×2 uses

```ts
export type MergeRecord
```

Whose merge it is: its gate runs' record, and the task's id for its merge fact (null: no merge fact, a wave or plan landing).

<a id="interface-SquashLanding"></a>

**`SquashLanding`** · `src/task/merge.ts:136-141` · interface · ×1 files · ×1 uses

```ts
export interface SquashLanding
```

<a id="interface-TARGET_MOVED_EXIT"></a>

**`TARGET_MOVED_EXIT`** · `src/task/merge.ts:79` · constant · ×1 files · ×1 uses

```ts
export const TARGET_MOVED_EXIT
```

Exit code of `move-target.sh` when the branch moved past the base of the commit it was to move to: read again and retry.

<a id="interface-commitRestingWork"></a>

**`commitRestingWork`** · `src/task/merge.ts:187-196` · function · ×1 files · ×1 uses

```ts
export async function commitRestingWork(exec: Exec, root: string, task: MergedTask): Promise<string | null>
```

Commits a stopped task's work in `root` on its branch, but its protected paths. Null when committed or nothing to
commit; the reason, and no commit, when the checkout is not ready: such a folder is left for the next run.

<a id="interface-mergeCommit"></a>

**`mergeCommit`** · `src/task/merge.ts:249-254` · function · ×1 files · ×1 uses

```ts
export async function mergeCommit(exec: Exec, cwd: string, ours: string, theirs: string, message: string): Promise<{ commit: string | null; conflicts: string[] }>
```

The commit merging `theirs` into `ours` (first parent `ours`), built without a worktree; null with the conflicting paths.

<a id="interface-prepareTaskBranch"></a>

**`prepareTaskBranch`** · `src/task/merge.ts:178-181` · function · ×1 files · ×1 uses

```ts
export async function prepareTaskBranch(exec: Exec, root: string, task: MergedTask, protectedGlobs: string[], message = task.title): Promise<void>
```

Commits the task's worktree (`commitWorktree`) and squashes its branch onto its base (`squashOntoBase`).

<a id="interface-squashSubjects"></a>

**`squashSubjects`** · `src/task/merge.ts:331-334` · function · ×1 files · ×1 uses

```ts
export async function squashSubjects(exec: Exec, root: string, onto: string, head: string): Promise<string[]>
```

The subjects a squash lists: `onto..head` oldest first, without merges and stack commits (a conflict task's replaced head sits on one).

<a id="interface-MergeInput"></a>

**`MergeInput`** · `src/task/merge.ts:90-134` · interface · ×0 files · ×0 uses

```ts
export interface MergeInput
```

<a id="interface-squashCommit"></a>

**`squashCommit`** · `src/task/merge.ts:341-355` · function · ×0 files · ×0 uses

```ts
export async function squashCommit(exec: Exec, root: string, head: string, onto: string, squash: SquashLanding): Promise<string>
```

The commit a squash lands for the gated `head` on `onto` (`MergeInput.squash`): `ref` set to `head`, then
one commit of `head`'s tree on `onto`. `head` itself when it is one commit on `onto` or `onto` (then no ref is set).
Never on the target's tip of now: a target that moved during the gates fails the move (`TARGET_MOVED_EXIT`).
