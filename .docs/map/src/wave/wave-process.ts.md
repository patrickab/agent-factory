# `src/wave/wave-process.ts`

Process-wide state of the wave runner's steps: stop flag, command runner, stage-change append, held review slot.

Holds the runner process's module state (a `CommandRunner`, `stopping`, an abort controller, the review pi-slot lease) and the one stage change (`moveStage`), a compare-and-append on the stage left, with the choosers (`choice`) stages return. Stage modules import it; nothing outside the runner's modules should.

Consumes:
- wave-store appendWaveEvents, waveSlotDependencies
- wave-kept recordWaveKept
- pool/pi-slots acquireSlot
- base/run CommandRunner; base/git abortLeftoverRebase; task/merge saveDeadTaskWork

Provides:
- moveStage, choice, Chooser, StageChoice, Next, landed
- holdReviewSlot / releaseReviewSlot, targetConfig
- stopRunner, stopping, stopped, runner, reviewEachDeps, log, MARKER_POLL_MS
- FactoryToolCall type (handed down from the runner entry): a `factory` tool call as the supervisor, or as the orchestrator with its `wave`; answers the card and the action's result

Invariants:
- A stopping runner records no stage change except a landed merge (the target already moved)
- Stage detail is stored path-free: review folder named by wave, repo paths relative, other absolute paths `<path>`; the original goes to the log
- Entering a final stage records the wave's kept record
- A stage change that finds the wave left `from` records nothing
- The review slot links the wave's cross-repository dependencies, so its review and merge gates see them

State:
- module-level `stopping`, `stopped`, `runner`, `reviewLease` (one runner process = one wave)

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/wave-kept.ts`](wave-kept.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Imported by

- [`src/plan/plan-stage.ts`](../plan/plan-stage.ts.md)
- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-review.ts`](wave-review.ts.md)
- [`src/wave/wave-runner.ts`](wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`choice`](#interface-choice) | function | ×3 | ×27 |  | `src/wave/wave-process.ts:54-56` |
| [`log`](#interface-log) | function | ×3 | ×27 |  | `src/wave/wave-process.ts:38-40` |
| [`runner`](#interface-runner) | constant | ×3 | ×21 |  | `src/wave/wave-process.ts:28` |
| [`stopping`](#interface-stopping) | constant | ×3 | ×8 |  | `src/wave/wave-process.ts:30` |
| [`Chooser`](#interface-Chooser) | type | ×2 | ×5 | Chooses a stage change from the wave's fold read under its log lock. | `src/wave/wave-process.ts:52` |
| [`FactoryToolCall`](#interface-FactoryToolCall) | type | ×2 | ×5 | The `factory` tool (`callFactoryTool`) called as the supervisor, or as the wave's orchestrator on its own `wave`: the… | `src/wave/wave-process.ts:49` |
| [`Next`](#interface-Next) | type | ×2 | ×5 | What one look at the wave asks for next: another look now, a wait for a poke, or the end (the wave rests). | `src/wave/wave-process.ts:26` |
| [`isJobRunning`](#interface-isJobRunning) | function | ×2 | ×4 | Whether a background job of `kind` runs; without `kind`, whether any does. | `src/wave/wave-process.ts:148-150` |
| [`moveStage`](#interface-moveStage) | function | ×2 | ×6 | The one stage change of the runner: a compare-and-append on `from` (`appendWaveEvents`), the change chosen under the… | `src/wave/wave-process.ts:69-89` |
| [`releaseReviewSlot`](#interface-releaseReviewSlot) | function | ×2 | ×3 | Releases the held review folder, its HEAD detached so the branch is free; idempotent. | `src/wave/wave-process.ts:129-133` |
| [`reviewEachDeps`](#interface-reviewEachDeps) | constant | ×2 | ×2 | The review queue's process-wide part (`review-each.ts`). | `src/wave/wave-process.ts:179-183` |
| [`MARKER_POLL_MS`](#interface-MARKER_POLL_MS) | constant | ×1 | ×1 | How often the wait looks for the poke marker. | `src/wave/wave-process.ts:23` |
| [`StageChoice`](#interface-StageChoice) | type | ×1 | ×1 | A stage change: where to, why, and the events that go before its `stage` event. | `src/wave/wave-process.ts:43` |
| [`holdReviewSlot`](#interface-holdReviewSlot) | function | ×1 | ×2 | The review folder: the pi-slot this process holds for the wave, else one leased on the wave's branch. Null when the… | `src/wave/wave-process.ts:119-126` |
| [`runInBackground`](#interface-runInBackground) | function | ×1 | ×2 | Runs `job` in the background unless one of its `kind` runs or the runner stops. A job that answers true changed what… | `src/wave/wave-process.ts:157-171` |
| [`settleJobs`](#interface-settleJobs) | function | ×1 | ×1 | Waits for the running background jobs: a stopping runner ends only after them, no pi-slot lease outlives it. | `src/wave/wave-process.ts:174-176` |
| [`stopRunner`](#interface-stopRunner) | function | ×1 | ×1 | Stops the process's steps: the stop flag, the running agents' signal and the running commands. | `src/wave/wave-process.ts:136-140` |
| [`stopped`](#interface-stopped) | constant | ×1 | ×2 | Aborted when the runner stops: the launch of a task in progress is undone, no further one starts. | `src/wave/wave-process.ts:33` |
| [`targetConfig`](#interface-targetConfig) | function | ×1 | ×2 | The rules of the target's tip. | `src/wave/wave-process.ts:109-112` |
| [`landed`](#interface-landed) | constant | ×0 | ×0 | Whether `choose` lands the merge of the step at `fold`; `merge`'s choosers do not look at the fold they get. | `src/wave/wave-process.ts:59` |

<a id="interface-choice"></a>

**`choice`** · `src/wave/wave-process.ts:54-56` · function · ×3 files · ×27 uses

```ts
export function choice(to: WaveStage, reason: WaveReason | null, detail: string | null = null, events: NewWaveEvent[] = []): Chooser
```

<a id="interface-log"></a>

**`log`** · `src/wave/wave-process.ts:38-40` · function · ×3 files · ×27 uses

```ts
export function log(id: string, text: string): void
```

<a id="interface-runner"></a>

**`runner`** · `src/wave/wave-process.ts:28` · constant · ×3 files · ×21 uses

```ts
export const runner
```

<a id="interface-stopping"></a>

**`stopping`** · `src/wave/wave-process.ts:30` · constant · ×3 files · ×8 uses

```ts
export let stopping
```

<a id="interface-Chooser"></a>

**`Chooser`** · `src/wave/wave-process.ts:52` · type · ×2 files · ×5 uses

```ts
export type Chooser
```

Chooses a stage change from the wave's fold read under its log lock.

<a id="interface-FactoryToolCall"></a>

**`FactoryToolCall`** · `src/wave/wave-process.ts:49` · type · ×2 files · ×5 uses

```ts
export type FactoryToolCall
```

The `factory` tool (`callFactoryTool`) called as the supervisor, or as the wave's orchestrator on its own `wave`: the
runner entry hands it to its stages, actions/ lies above wave.

<a id="interface-Next"></a>

**`Next`** · `src/wave/wave-process.ts:26` · type · ×2 files · ×5 uses

```ts
export type Next
```

What one look at the wave asks for next: another look now, a wait for a poke, or the end (the wave rests).

<a id="interface-isJobRunning"></a>

**`isJobRunning`** · `src/wave/wave-process.ts:148-150` · function · ×2 files · ×4 uses

```ts
export function isJobRunning(kind?: JobKind): boolean
```

Whether a background job of `kind` runs; without `kind`, whether any does.

<a id="interface-moveStage"></a>

**`moveStage`** · `src/wave/wave-process.ts:69-89` · function · ×2 files · ×6 uses

```ts
export async function moveStage(fold: WaveFold, from: WaveStage, choose: Chooser | null): Promise<StageChoice | null>
```

The one stage change of the runner: a compare-and-append on `from` (`appendWaveEvents`), the change chosen under the
log lock so nothing appended meanwhile makes it stale. Resolves with the recorded choice, null when none (no
chooser, the wave left `from`, the runner stops). Its two rules:
- a stopping runner records nothing but a landed merge: a step the stop cut short (a killed gate, an aborted
  reviewer or launch) says nothing about the wave
- the detail is stored without paths (`pathFree`, invariant 10)

<a id="interface-releaseReviewSlot"></a>

**`releaseReviewSlot`** · `src/wave/wave-process.ts:129-133` · function · ×2 files · ×3 uses

```ts
export async function releaseReviewSlot(): Promise<void>
```

Releases the held review folder, its HEAD detached so the branch is free; idempotent.

<a id="interface-reviewEachDeps"></a>

**`reviewEachDeps`** · `src/wave/wave-process.ts:179-183` · constant · ×2 files · ×2 uses

```ts
export const reviewEachDeps: Omit<ReviewEachDeps, "log" | "env">
```

The review queue's process-wide part (`review-each.ts`).

<a id="interface-MARKER_POLL_MS"></a>

**`MARKER_POLL_MS`** · `src/wave/wave-process.ts:23` · constant · ×1 files · ×1 uses

```ts
export const MARKER_POLL_MS
```

How often the wait looks for the poke marker.

<a id="interface-StageChoice"></a>

**`StageChoice`** · `src/wave/wave-process.ts:43` · type · ×1 files · ×1 uses

```ts
export type StageChoice
```

A stage change: where to, why, and the events that go before its `stage` event.

<a id="interface-holdReviewSlot"></a>

**`holdReviewSlot`** · `src/wave/wave-process.ts:119-126` · function · ×1 files · ×2 uses

```ts
export async function holdReviewSlot(fold: WaveFold): Promise<PiSlot | null>
```

The review folder: the pi-slot this process holds for the wave, else one leased on the wave's branch. Null when the
runner stops while queued. A rebase a dead run left in progress is aborted. No agent runs in it. Its gates see the
wave's cross-repository dependencies.

<a id="interface-runInBackground"></a>

**`runInBackground`** · `src/wave/wave-process.ts:157-171` · function · ×1 files · ×2 uses

```ts
export function runInBackground(id: string, kind: JobKind, job: () => Promise<boolean>): void
```

Runs `job` in the background unless one of its `kind` runs or the runner stops. A job that answers true changed what
the next look acts on: it pokes the wave, so the runner looks again at once. A job that throws is logged and pokes
nothing: the next look after the poll picks it again, as a failed step would.

<a id="interface-settleJobs"></a>

**`settleJobs`** · `src/wave/wave-process.ts:174-176` · function · ×1 files · ×1 uses

```ts
export async function settleJobs(): Promise<void>
```

Waits for the running background jobs: a stopping runner ends only after them, no pi-slot lease outlives it.

<a id="interface-stopRunner"></a>

**`stopRunner`** · `src/wave/wave-process.ts:136-140` · function · ×1 files · ×1 uses

```ts
export function stopRunner(): void
```

Stops the process's steps: the stop flag, the running agents' signal and the running commands.

<a id="interface-stopped"></a>

**`stopped`** · `src/wave/wave-process.ts:33` · constant · ×1 files · ×2 uses

```ts
export const stopped
```

Aborted when the runner stops: the launch of a task in progress is undone, no further one starts.

<a id="interface-targetConfig"></a>

**`targetConfig`** · `src/wave/wave-process.ts:109-112` · function · ×1 files · ×2 uses

```ts
export async function targetConfig(declaration: WaveDeclaration, root: string)
```

The rules of the target's tip.

<a id="interface-landed"></a>

**`landed`** · `src/wave/wave-process.ts:59` · constant · ×0 files · ×0 uses

```ts
export const landed
```

Whether `choose` lands the merge of the step at `fold`; `merge`'s choosers do not look at the fold they get.
