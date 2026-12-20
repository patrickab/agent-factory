# `src/wave/wave-review.ts`

Wave runner stages reviewing and merging: rebase, suite gates, fit pass, conflicts, the one-commit landing.

`review` holds the review pi-slot, requires a clean tree, rebases onto the target (a conflict becomes a conflict task), runs `merge_gates` once (failure blocks `gates`/`infra`), skips with `merged` when nothing differs, goes straight to `merging` for fewer than two given tasks, else runs the fit pass and chooses via `afterFit` (fix task up to REVIEWER_FIX_CAP, else `rejected`). `merge` runs the merge queue `asIs` with squash landing: the wave lands as one commit on the target, its task commits kept under `refs/factory/waves/...`; a landing already done (found from git) is finished, never repeated. Takes `recordPoints` from the runner entry.

Consumes:
- task/merge (mergeTask, rebaseWorktree, squashSubjects)
- task/gates runGates
- review-each reviewFit/fitFix, wave-fixes conflictTask/reviewerFixEvents
- wave-process (holdReviewSlot, targetConfig, runner, choice)
- wave-views lookWave, wave-store
- recordRunFact (base/run-facts.ts)

Provides:
- review, merge (each returns a Chooser or null)
- suiteRulingDetail, waveCommitsRef, squashMessage, RecordPoints

Invariants:
- The merge gates run again only when the target moved from `gatedCommit`
- A failed suite keeps its whole output in `suite-output.log` for the ruling
- A dirty worktree blocks `dirty` before and after gates (gates rewriting tracked files)
- A landing whose change holds conflict markers blocks the wave `conflict`, naming the files
- A landing recorded is never made twice: `landedSquash` checks the ref and the target's tip tree and message
- Points recording failure is noted to the supervisor and never stops the landing
- Suite and landing merge gates are gate facts of kind `landing` (task null, no merge fact)
- A landing records one `landing` span from the last merge intent (right before the target's move, after every gate) to the merged result; a landing found done on resume records none

Facts:
- Only imported by the runner, other stage modules and tests
- The landed wave's branch is deleted after the review slot is released

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/wave-fixes.ts`](wave-fixes.ts.md)
- [`src/wave/wave-process.ts`](wave-process.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/wave/wave-runner.ts`](wave-runner.ts.md)
- [`src/wave/wave-test-kit.ts`](wave-test-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`merge`](#interface-merge) | function | ×1 | ×1 | `merging`: the merge queue, merge gates and the fast-forward of the target to the wave's one commit. The merge gates… | `src/wave/wave-review.ts:257-335` |
| [`review`](#interface-review) | function | ×1 | ×1 | `reviewing`: rebase, `merge_gates` (the full suite, once per wave: its tasks ran only what they reach; a failure… | `src/wave/wave-review.ts:98-166` |
| [`suiteRulingDetail`](#interface-suiteRulingDetail) | function | ×1 | ×1 | The ruling detail on failed suites: how it failed, the failing tests' names, the file with the whole output. | `src/wave/wave-review.ts:76-82` |
| [`waveCommitsRef`](#interface-waveCommitsRef) | function | ×1 | ×1 | `refs/factory/waves/&lt;tag with "/" as "-">-&lt;first 8 of the id>`: where a wave keeps its task commits. | `src/wave/wave-review.ts:207-209` |
| [`RecordPoints`](#interface-RecordPoints) | type | ×0 | ×0 | A merged wave's points appended to its plan's list (`recordWavePoints`), answering their counts. | `src/wave/wave-review.ts:251` |
| [`squashMessage`](#interface-squashMessage) | function | ×0 | ×0 | A wave's commit message: its title, one `- &lt;subject>` per commit, its tag and the ref of its commits. | `src/wave/wave-review.ts:212-214` |

<a id="interface-merge"></a>

**`merge`** · `src/wave/wave-review.ts:257-335` · function · ×1 files · ×1 uses

```ts
export async function merge(fold: WaveFold, recordPoints: RecordPoints): Promise<Chooser | null>
```

`merging`: the merge queue, merge gates and the fast-forward of the target to the wave's one commit. The merge gates
are skipped on the commit they passed on before the review (`gatedCommit`): they run again only when the target moved since.

<a id="interface-review"></a>

**`review`** · `src/wave/wave-review.ts:98-166` · function · ×1 files · ×1 uses

```ts
export async function review(fold: WaveFold): Promise<Chooser | null>
```

`reviewing`: rebase, `merge_gates` (the full suite, once per wave: its tasks ran only what they reach; a failure
blocks, `gates`, before any reviewer starts; an orchestrated wave's orchestrator rules on it, `suiteFailed`), reviewer (the fit
pass, only for a wave given two or more tasks; with fewer it goes to `merging` with no review event), then the stage
the verdict asks for. The gate event names the commit they passed on: the merge runs them again only on another one.

<a id="interface-suiteRulingDetail"></a>

**`suiteRulingDetail`** · `src/wave/wave-review.ts:76-82` · function · ×1 files · ×1 uses

```ts
export async function suiteRulingDetail(fold: WaveFold): Promise<string>
```

The ruling detail on failed suites: how it failed, the failing tests' names, the file with the whole output.

<a id="interface-waveCommitsRef"></a>

**`waveCommitsRef`** · `src/wave/wave-review.ts:207-209` · function · ×1 files · ×1 uses

```ts
export function waveCommitsRef(declaration: Pick<WaveDeclaration, "id" | "tag">): string
```

`refs/factory/waves/<tag with "/" as "-">-<first 8 of the id>`: where a wave keeps its task commits.

<a id="interface-RecordPoints"></a>

**`RecordPoints`** · `src/wave/wave-review.ts:251` · type · ×0 files · ×0 uses

```ts
export type RecordPoints
```

A merged wave's points appended to its plan's list (`recordWavePoints`), answering their counts.

<a id="interface-squashMessage"></a>

**`squashMessage`** · `src/wave/wave-review.ts:212-214` · function · ×0 files · ×0 uses

```ts
export function squashMessage(declaration: Pick<WaveDeclaration, "id" | "tag" | "title">, subjects: readonly string[]): string
```

A wave's commit message: its title, one `- <subject>` per commit, its tag and the ref of its commits.
