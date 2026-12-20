# `src/wave/review-each.ts`

A wave's per-task review queue and fit pass: a resumed Pi session or a fresh thread per review; hands verdicts over.

`nextReview` reviews the first started task resting `reviewing` whose round has no verdict and records a `task_review` event; `handOverVerdicts` delivers recorded verdicts as `/factory reviewed`. `reviewFit` is the one fit pass over the whole wave diff. On Pi both resume the wave's reviewer session (id = wave id); when agents run on the t3 engine (engine.agents true) each review is a fresh thread whose prompt carries earlier verdicts as text. Each runs in a pi-slot at the reviewed commit with the wave's `.deps` links; a task review whose change is user-visible runs there between the preview's start and stop (review-preview.ts). A change whose patch id an earlier round approved is approved again without a reviewer.

Consumes:
- task/reviewer runReviewer, gatesSection, verdictEnding
- review-preview.ts withTaskPreview, previewInstruction, recordedUiChecks
- base/config loadTaskFiles: the role prompt at the wave's base, review_preview at the reviewed commit
- base/engine agentEngine: thread or Pi form of the prompt
- agents/role-child withRoleSlot/composedPrompt, context-launcher compose, context-map taskMap
- wave-store waveReviewsDir, appendWaveEvents, waveSlotDependencies
- git helpers (changeId, taskBase, treeDiff); task session entries (factory-state entries with their timestamps) and task records
- contracts.ts, gates-prove proofView (flaky tests)
- task/launch messageTask, liveRunners
- base/run-facts recordRunFact

Provides:
- nextReview, handOverVerdicts, reviewFit, fitFix, reviewedCommand
- ReviewEachDeps (exec, cancelled, env, log, delivered), WaveReviewerRun

Invariants:
- task_review is recorded before the hand-over so a dead runner re-hands it; the task applies a verdict only while resting `reviewing` in that round
- A task_review's uiChecks come from recordedUiChecks: without a preview the run's own, absent when empty (absent = no UI review); with a user-visible change never empty (not_checked when the preview did not come up or the reviewer ran none); a re-approval of an unchanged change copies the approved review's; reviewedCommand hands them to the task
- Only a task review gets a preview, never the fit pass; the preview's browser values reach the reviewer only when it is ready, and the instruction names its URL or why none runs
- A review cut short by the runner stop records nothing
- At most DELIVERIES (3) hand-overs per task round per process before the wave blocks; `busy` uses no try
- An approved task stacked on unmerged tasks is held, not delivered
- Pi reviewer session model/prompt/tools identical at every resume (cache prefix)
- A thread reviewer's context holds no earlier diff: earlier verdicts and findings reach it only as text (earlierVerdictLines)
- A due review records one `review_wait` span (agent `<role ?? coder>:<task id>`) from the timestamp of the task's last factory-state entry to the review job's start, before the reviewer's slot wait, so it never overlaps the reviewer's `slot_wait`

Facts:
- Marked DECISION GATE: reviewer tier is the repo's `reviewer` role tier at each resume, no thinking level
- On Pi, contracts unchanged since the last review are replaced by a pointer line (hash compare); a thread always gets them in full
- Task review on a thread: the task's earlier rounds' verdicts and findings; fit pass: each started task's last verdict plus the wave's earlier fit rounds
- A preview's browser session is `review-<task id>-<round>`, its screenshots `<wave reviews dir>/screenshots/<key>-round-<round>/`

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/agents/context-map.ts`](../agents/context-map.ts.md)
- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/engine.ts`](../base/engine.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/contracts.ts`](contracts.ts.md)
- [`src/wave/gates-prove.ts`](gates-prove.ts.md)
- [`src/wave/review-preview.ts`](review-preview.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-tasks.ts`](wave-tasks.ts.md)

## Imported by

- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-process.ts`](wave-process.ts.md)
- [`src/wave/wave-review.ts`](wave-review.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ReviewEachDeps`](#interface-ReviewEachDeps) | interface | ×1 | ×1 |  | `src/wave/review-each.ts:56-64` |
| [`fitFix`](#interface-fitFix) | function | ×1 | ×1 | The `fix:` task of a fit pass's blocker and major findings. | `src/wave/review-each.ts:265-270` |
| [`handOverVerdicts`](#interface-handOverVerdicts) | function | ×1 | ×1 | Hands each task resting `reviewing` its recorded verdict when it may receive it: a rejection at once, an approval once… | `src/wave/review-each.ts:334-344` |
| [`nextReview`](#interface-nextReview) | function | ×1 | ×1 | The review of the first task resting `reviewing` whose round has no recorded verdict, null when none waits. The review… | `src/wave/review-each.ts:316-327` |
| [`reviewFit`](#interface-reviewFit) | function | ×1 | ×1 | The end of a wave's review: one pass of the wave's reviewer session on how its tasks fit together, the wave's whole… | `src/wave/review-each.ts:236-262` |
| [`WaveReviewerRun`](#interface-WaveReviewerRun) | type | ×0 | ×0 | A run of the wave's reviewer session with its verdict: only a blocker or major finding rejects. | `src/wave/review-each.ts:121` |
| [`reviewedCommand`](#interface-reviewedCommand) | function | ×0 | ×0 | The `/factory reviewed` command of a recorded review. | `src/wave/review-each.ts:273-286` |

<a id="interface-ReviewEachDeps"></a>

**`ReviewEachDeps`** · `src/wave/review-each.ts:56-64` · interface · ×1 files · ×1 uses

```ts
export interface ReviewEachDeps
```

<a id="interface-fitFix"></a>

**`fitFix`** · `src/wave/review-each.ts:265-270` · function · ×1 files · ×1 uses

```ts
export function fitFix(round: number, findings: readonly Finding[]): { title: string; request: string }
```

The `fix:` task of a fit pass's blocker and major findings.

<a id="interface-handOverVerdicts"></a>

**`handOverVerdicts`** · `src/wave/review-each.ts:334-344` · function · ×1 files · ×1 uses

```ts
export async function handOverVerdicts(fold: WaveFold, states: TaskStates, deps: ReviewEachDeps): Promise<boolean | string>
```

Hands each task resting `reviewing` its recorded verdict when it may receive it: a rejection at once, an approval
once every task it is stacked on merged. True when it handed one over (or found its task's lock busy: look again),
else the detail that blocks the wave: a verdict whose hand-overs ran out of tries.

<a id="interface-nextReview"></a>

**`nextReview`** · `src/wave/review-each.ts:316-327` · function · ×1 files · ×1 uses

```ts
export async function nextReview(fold: WaveFold, states: TaskStates, deps: ReviewEachDeps): Promise<(() => Promise<boolean>) | null>
```

The review of the first task resting `reviewing` whose round has no recorded verdict, null when none waits. The
review records its verdict and answers true, false when cut short.

<a id="interface-reviewFit"></a>

**`reviewFit`** · `src/wave/review-each.ts:236-262` · function · ×1 files · ×1 uses

```ts
export async function reviewFit(fold: WaveFold, input: { root: string; round: number; diff: TaskDiff; gates: GateData[] }, deps: ReviewEachDeps): Promise<WaveReviewerRun | null>
```

The end of a wave's review: one pass of the wave's reviewer session on how its tasks fit together, the wave's
whole change (`diff`, against the target) behind `read_diff`. Null when cut short.

<a id="interface-WaveReviewerRun"></a>

**`WaveReviewerRun`** · `src/wave/review-each.ts:121` · type · ×0 files · ×0 uses

```ts
export type WaveReviewerRun
```

A run of the wave's reviewer session with its verdict: only a blocker or major finding rejects.

<a id="interface-reviewedCommand"></a>

**`reviewedCommand`** · `src/wave/review-each.ts:273-286` · function · ×0 files · ×0 uses

```ts
export function reviewedCommand(review: WaveTaskReview, sessionFilePath: string | null): string
```

The `/factory reviewed` command of a recorded review.
