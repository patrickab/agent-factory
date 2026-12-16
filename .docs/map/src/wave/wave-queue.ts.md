# `src/wave/wave-queue.ts`

Queue of waves waiting on others (`after`): resolving names, the wait/stack look, starting a queued wave, pokes.

`resolveAfter` turns tags/ids/prefixes into wave ids (no self, cycle, cancelled or foreign-target waves). `afterLook` classifies named waves as waiting (tasks not merged), stackedOn (tasks merged but wave not merged, or all unmerged for a started wave) and a `never` reason. `startQueuedWave` cuts the wave branch (target tip, or a stack commit) and appends `start`. `cutWaveBranch` only moves a still-empty branch. `pokeQueuedAfter` wakes waves that name a moved wave.

Consumes:
- wave-store (readWave, listWaves, appendWaveEvents, liveWaveRunners, pokeWave)
- wave-views wavesAfter
- task/launch stackCommit; base/git taskBase

Provides:
- resolveAfter, afterLook, queueStalled, recordNeverStart, startQueuedWave, cutWaveBranch, pokeQueuedAfter

Invariants:
- A removed waited-for wave counts as merged for a started wave (removal guard), but means never-start for an unstarted one
- cutWaveBranch throws when the branch holds commits the target lacks
- A stack that conflicts or whose branch is gone waits for the next poke; a failed branch move blocks `infra`
- Never-start is recorded once (a stage event only when the detail differs)

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-runner.ts`](wave-runner.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`afterLook`](#interface-afterLook) | function | ×3 | ×3 | One walk over the waves `fold` names, in `after` order. `waiting`: those that keep a wave not started from starting… | `src/wave/wave-queue.ts:38-65` |
| [`resolveAfter`](#interface-resolveAfter) | function | ×2 | ×2 | The ids of the waves `after` names among `waves` (the repository's) on `wave.target`: an id or a unique prefix of one,… | `src/wave/wave-queue.ts:152-181` |
| [`cutWaveBranch`](#interface-cutWaveBranch) | function | ×1 | ×1 | Moves the wave's still empty branch (at its base, or on the target) to the target's tip, or to a stack commit of the… | `src/wave/wave-queue.ts:106-117` |
| [`pokeQueuedAfter`](#interface-pokeQueuedAfter) | function | ×1 | ×1 | Pokes every wave not final that names the wave `id`: a queued one whose last named wave this was starts. A poke that… | `src/wave/wave-queue.ts:138-144` |
| [`queueStalled`](#interface-queueStalled) | function | ×1 | ×1 | A queued wave that can start and that nothing starts: every wave it names is merged, and neither its runner nor one of… | `src/wave/wave-queue.ts:24-29` |
| [`recordNeverStart`](#interface-recordNeverStart) | function | ×1 | ×1 | Records why the queued wave can never start (one `stage` event, still `queued`, once). True when it never can. | `src/wave/wave-queue.ts:68-73` |
| [`startQueuedWave`](#interface-startQueuedWave) | function | ×1 | ×1 | The wave's runner on a queued wave: when every wave it names has its tasks merged it starts (its branch moved to the… | `src/wave/wave-queue.ts:82-99` |

<a id="interface-afterLook"></a>

**`afterLook`** · `src/wave/wave-queue.ts:38-65` · function · ×3 files · ×3 uses

```ts
export async function afterLook(fold: WaveFold, all?: readonly WaveFile[]): Promise<AfterLook>
```

One walk over the waves `fold` names, in `after` order. `waiting`: those that keep a wave not started from starting
(tasks not merged); `stackedOn`: those it would start on, or for a started wave every one not merged (its stack);
`never`: why it can never start or merge (a named wave cancelled, or removed before it started), else null. A
removed wave counts as merged for a started wave: the removal guard lets only a merged wave go under it. `all`: the
waves read already (else each is read).

<a id="interface-resolveAfter"></a>

**`resolveAfter`** · `src/wave/wave-queue.ts:152-181` · function · ×2 files · ×2 uses

```ts
export function resolveAfter(raw: string[] | undefined, waves: readonly WaveFile[], wave: { id: string; tag: string; target: string }, action: string): string[]
```

The ids of the waves `after` names among `waves` (the repository's) on `wave.target`: an id or a unique prefix of
one, or a tag (the newest wave carrying it that is not cancelled). `wave`: the wave that waits (`id: ""` for one
being declared). The wave itself, a wave waiting for it (a cycle), a name no wave of the target carries, a
cancelled wave: `invalid`, the text starting with `action`.

<a id="interface-cutWaveBranch"></a>

**`cutWaveBranch`** · `src/wave/wave-queue.ts:106-117` · function · ×1 files · ×1 uses

```ts
export async function cutWaveBranch(fold: WaveFold, stackedOn: readonly string[]): Promise<string | null>
```

Moves the wave's still empty branch (at its base, or on the target) to the target's tip, or to a stack commit of
the changes of the waves `stackedOn` on it; resolves with that commit, null when the stack cannot be built yet.
Throws when the branch holds commits of its own or the move fails.

<a id="interface-pokeQueuedAfter"></a>

**`pokeQueuedAfter`** · `src/wave/wave-queue.ts:138-144` · function · ×1 files · ×1 uses

```ts
export async function pokeQueuedAfter(id: string, env?: RunnerEnv): Promise<string[]>
```

Pokes every wave not final that names the wave `id`: a queued one whose last named wave this was starts. A poke
that fails is left to the next one (`waves.retry`); the error is returned for the runner's log.

<a id="interface-queueStalled"></a>

**`queueStalled`** · `src/wave/wave-queue.ts:24-29` · function · ×1 files · ×1 uses

```ts
export async function queueStalled(fold: WaveFold, look: AfterLook, running: boolean): Promise<boolean>
```

A queued wave that can start and that nothing starts: every wave it names is merged, and neither its
runner nor one of theirs lives (a merged wave's runner died before it poked). It counts as interrupted; `waves.retry`
pokes it. One it would stack on waits for that wave's runner, which pokes it (a stack that conflicts waits for the merge).

<a id="interface-recordNeverStart"></a>

**`recordNeverStart`** · `src/wave/wave-queue.ts:68-73` · function · ×1 files · ×1 uses

```ts
export async function recordNeverStart(fold: WaveFold): Promise<boolean>
```

Records why the queued wave can never start (one `stage` event, still `queued`, once). True when it never can.

<a id="interface-startQueuedWave"></a>

**`startQueuedWave`** · `src/wave/wave-queue.ts:82-99` · function · ×1 files · ×1 uses

```ts
export async function startQueuedWave(id: string): Promise<boolean>
```

The wave's runner on a queued wave: when every wave it names has its tasks merged it starts (its branch moved to the
target's tip, or to a stack commit of the changes of the waves not merged yet, then a `start` event with that commit
as `base`), else it rests, recording why when it never can. Its branch holding commits of its own, or the move
failing: `blocked`. A stack that cannot be built (a conflict, a stacked branch gone) rests until the next poke.
Resolves with whether the wave moved on (look again).
