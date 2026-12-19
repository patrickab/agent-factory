# `src/wave/wave-declare.ts`

waves.start and waves.add: declare a wave in full or not at all, and add/replace its tasks.

`declareWave` validates params, resolves repo settings over caller overrides into the wave's frozen `overrides`, requires the models, derives the target (plan's branch or checked-out branch), resolves `after`, syncs a plan's central branch, frees a cancelled wave's branch, starts a base gate proof (none when queued; a plan wave's proof links the wave's dependencies), cuts the branch, writes the declaration and tasks, pokes the runner, then records the wave's `wave` run fact; any failure before the fact undoes branch, record and tasks. `addWaveTasks` validates and appends specs under the log lock (checking file overlaps on the wave as it stands after `replaces`, dropping unreachable tasks) and cancels replaced started tasks after the append.

Consumes:
- WavePlanSteps injected by the caller (plan/ lies above wave)
- gates-prove baseProof, contracts waveContracts
- wave-store storeDependencies (a plan store's dependencies), planNameOf
- wave-tasks validateTaskSpecs/checkFileOverlaps/unreachableKeys
- wave-queue resolveAfter, wave-cancel detachOrphanedBranch
- base/settings, models.requireModels, task/launch helpers
- base/run-facts recordRunFact, storeText

Provides:
- declareWave, addWaveTasks, waveBranchName, specificationIds
- WaveInput, DeclareContext, WavePlanSteps types

Invariants:
- Declared in full or not at all (undoWaveStart)
- Freeing the branch is the last check, since it changes git state
- A wave with a goal needs a plan; a wave without a goal needs tasks
- A plan wave stores `dependencies` (contract dependency-checkouts) only when non-empty; given none, it gets its plan store's; a wave without a plan has none
- A plan wave's base proof links the dependencies computed for the wave (keyed by plan name); a wave without a plan's proof links none
- waves.add specs are checked again under the log lock; a closed wave takes no tasks
- The `after` rewrite for replaced keys has one home (`retargetedAfter`), used by the retarget events and by the file-overlap check, so the check sees the order the events will write
- A wave that never started returns to `queued` on add, a started one to `building`; orchestrating stays orchestrating
- Every declared wave records one `wave` fact after it stands (outside the undo block), which puts it into run facts' coveredWaves; recording never fails the declaration

Facts:
- Marked DECISION GATEs: rounds/models resolution, required models, thinking level
- The wave fact's factoryYaml is the hash of the exact untrimmed `git show <base>:factory.yaml` text (null when absent); `runCommand` needs `maxStdoutChars` to keep stdout
- waves.start (the action) passes no dependencies: only the approval sets them

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/models.ts`](../base/models.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/wave/contracts.ts`](contracts.ts.md)
- [`src/wave/gates-prove.ts`](gates-prove.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-tasks.ts`](wave-tasks.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-stage.ts`](../plan/plan-stage.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`declareWave`](#interface-declareWave) | function | ×4 | ×4 | Declares a wave (`waves.start`) and pokes its runner; answers its view. | `src/wave/wave-declare.ts:118-198` |
| [`WavePlanSteps`](#interface-WavePlanSteps) | type | ×2 | ×2 | The plan steps of declaring or updating a plan's wave (`WAVE_PLAN_STEPS` in `plan-store.ts`), run where its checks… | `src/wave/wave-declare.ts:108-115` |
| [`addWaveTasks`](#interface-addWaveTasks) | function | ×1 | ×1 | Adds `tasks` (`waves.add`'s, unchecked specs) to the wave `waveId` names and pokes its runner; answers its view. | `src/wave/wave-declare.ts:201-243` |
| [`specificationIds`](#interface-specificationIds) | function | ×1 | ×1 | A `specifications` param: specification ids, duplicates dropped, order kept; undefined when not given. | `src/wave/wave-declare.ts:79-84` |
| [`DeclareContext`](#interface-DeclareContext) | type | ×0 | ×0 | Who declares: `cwd` names the target of a wave without a plan (its checked-out branch). | `src/wave/wave-declare.ts:105` |
| [`WaveInput`](#interface-WaveInput) | interface | ×0 | ×0 | What a wave is declared from: `waves.start`'s params, checked by its schema, its tag checked and its repo the primary… | `src/wave/wave-declare.ts:87-102` |
| [`waveBranchName`](#interface-waveBranchName) | function | ×0 | ×0 | The wave branch of `tag` on `target`: `&lt;target>-&lt;tag with "/" as "-">`. | `src/wave/wave-declare.ts:33-35` |

<a id="interface-declareWave"></a>

**`declareWave`** · `src/wave/wave-declare.ts:118-198` · function · ×4 files · ×4 uses

```ts
export async function declareWave(params: WaveInput, { cwd, env, origin }: DeclareContext, planSteps: WavePlanSteps)
```

Declares a wave (`waves.start`) and pokes its runner; answers its view.

<a id="interface-WavePlanSteps"></a>

**`WavePlanSteps`** · `src/wave/wave-declare.ts:108-115` · type · ×2 files · ×2 uses

```ts
export type WavePlanSteps
```

The plan steps of declaring or updating a plan's wave (`WAVE_PLAN_STEPS` in `plan-store.ts`), run where its checks reach them.

<a id="interface-addWaveTasks"></a>

**`addWaveTasks`** · `src/wave/wave-declare.ts:201-243` · function · ×1 files · ×1 uses

```ts
export async function addWaveTasks(waveId: string, tasks: unknown[], env: RunnerEnv | undefined)
```

Adds `tasks` (`waves.add`'s, unchecked specs) to the wave `waveId` names and pokes its runner; answers its view.

<a id="interface-specificationIds"></a>

**`specificationIds`** · `src/wave/wave-declare.ts:79-84` · function · ×1 files · ×1 uses

```ts
export function specificationIds(action: string, specifications: unknown): string[] | undefined
```

A `specifications` param: specification ids, duplicates dropped, order kept; undefined when not given.

<a id="interface-DeclareContext"></a>

**`DeclareContext`** · `src/wave/wave-declare.ts:105` · type · ×0 files · ×0 uses

```ts
export type DeclareContext
```

Who declares: `cwd` names the target of a wave without a plan (its checked-out branch).

<a id="interface-WaveInput"></a>

**`WaveInput`** · `src/wave/wave-declare.ts:87-102` · interface · ×0 files · ×0 uses

```ts
export interface WaveInput
```

What a wave is declared from: `waves.start`'s params, checked by its schema, its tag checked and its repo the primary checkout.

<a id="interface-waveBranchName"></a>

**`waveBranchName`** · `src/wave/wave-declare.ts:33-35` · function · ×0 files · ×0 uses

```ts
export function waveBranchName(target: string, tag: string): string
```

The wave branch of `tag` on `target`: `<target>-<tag with "/" as "-">`.
