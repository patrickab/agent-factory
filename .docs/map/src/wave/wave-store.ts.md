# `src/wave/wave-store.ts`

A wave's log, kept fold, per-repo index, markers, lock and poke; the one place waves are read and appended.

One memory-store `Log` per wave (`wave.jsonl` in its home; seq 1 = declaration), with a kept fold (`WAVE_FOLD`) so readers never fold. `appendWaveEvents` is a compare-and-append under the log lock, then touches the `.changed` marker and syncs the repo index. `listWaves` reads index entries by scope (open/recent/all) or a plan's store. `findWave` is where a wave name (id, id prefix or tag) resolves. Also owns the wave's sync records, the runner lock, poke marker and runner start (`pokeWave`), removal of a wave's links and markers, the plan name of a store, and the cross-repository dependencies of a plan store and of a wave's pi-slots.

Consumes:
- wave-record applyWaveEvent/initialFold
- memory-store Log/record/Fold; base/lock (lockFile, lockRunner, startRunner, withLock), base/spawn stopProcesses
- base/util readJsonl (skips a line cut short)
- task/tasks listTasks, tagInGroup
- SlotDependencies type from pool/pi-slots-folder

Provides:
- createWave, appendWaveEvent(s), readWave, listWaves, findWave, readWaveFolds, removeWave, rebuildWaveState
- WaveSync {at, commit, message}, appendWaveSync, readWaveSyncs (oldest first, [] when none; contract target-sync)
- listWaves: oldest first by declaration createdAt, ties (same millisecond) broken by id
- findWave(name): an id or unique id prefix first; else the newest wave with exactly that tag that is not cancelled; else not_found
- pokeWave, pokeWaveRunner, clearPoke, lockWave, liveWaveRunners, stopWaveRunners
- paths: waveDir, wavePath, waveLockPath, wavePokePath, waveChangedPath, waveReviewsDir, waveLogPath; waveHome
- waveRecords, noteToSupervisor (optional structured `ask` written onto the note event only when given), WAVE_RUNNER_PATH, RECENT_WAVES_MS
- planNameOf(store): the plan name of a store `<repo dir>/<plan name>`; the one home of that rule for every tier
- storeDependencies(store): the dependencies of the store's most recently declared wave that has any, [] when none (contract dependency-checkouts)
- waveSlotDependencies(declaration): the `.deps` links of a wave's pi-slots (plan name + declared dependencies), undefined without a plan

Invariants:
- Bump WAVE_FOLD.version whenever applyWaveEvent or WaveFold changes (memory-store replays each wave once)
- Syncs are never wave events (an older release's fold throws on an unknown kind): they live in their own file
- appendWaveSync is one unlocked appendFile per sync; its writer serialises its own appends
- The home (in the plan's store or factory `homes/`) survives removal; `wavesDir()/<id>` is a link made last, which makes the wave visible
- The poke marker is written before the lock attempt, so a live runner sees it before it ends
- The index is updated under its own lock, never under a wave log's
- An appendWaveEvents chooser must not append to the same wave (deadlock)
- Slot dependencies are keyed by the plan name, never the store path
- findWave reads every wave (scope all) only for a name no linked id starts with; an id prefix wins over a tag
- listWaves order is total and deterministic, never the directory-read order: the plan report's decision order and the notifier's notice order rely on it

State:
- `<factoryHome>/waves/`: links, `<id>.log/.lock/.changed/.poke`, `index/<repo>.json`
- wave home: `wave.jsonl`, `wave.fold`, `syncs.jsonl`, `reviews/`, `sessions/`, `orchestrator/`

Facts:
- A home is `<tag>/<first 8 chars of id>`: two waves with one tag need ids differing in their first 8 characters

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)

## Imported by

- [`scripts/backfill-wave-tables.ts`](../../scripts/backfill-wave-tables.ts.md)
- [`scripts/waves-list-sample.ts`](../../scripts/waves-list-sample.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/actions/factory-tool.ts`](../actions/factory-tool.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/notifier.ts`](../pi/notifier.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/architect-runner.ts`](../plan/architect-runner.ts.md)
- [`src/plan/owner-notes.ts`](../plan/owner-notes.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-points.ts`](../plan/plan-points.ts.md)
- [`src/plan/plan-stage.ts`](../plan/plan-stage.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/scenarios/scenario-kit.ts`](../scenarios/scenario-kit.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)
- [`src/wave/contracts.ts`](contracts.ts.md)
- [`src/wave/gates-prove.ts`](gates-prove.ts.md)
- [`src/wave/orchestrator.ts`](orchestrator.ts.md)
- [`src/wave/release-promotion.ts`](release-promotion.ts.md)
- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/scout-caller.ts`](scout-caller.ts.md)
- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-kept.ts`](wave-kept.ts.md)
- [`src/wave/wave-message.ts`](wave-message.ts.md)
- [`src/wave/wave-process.ts`](wave-process.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-remove.ts`](wave-remove.ts.md)
- [`src/wave/wave-retry.ts`](wave-retry.ts.md)
- [`src/wave/wave-review.ts`](wave-review.ts.md)
- [`src/wave/wave-runner.ts`](wave-runner.ts.md)
- [`src/wave/wave-table.ts`](wave-table.ts.md)
- [`src/wave/wave-task-start.ts`](wave-task-start.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-test-kit.ts`](wave-test-kit.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)
- [`src/wave/wave-wait.ts`](wave-wait.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`listWaves`](#interface-listWaves) | function | ×27 | ×36 | The waves `filter` chooses (`WaveFilter`), oldest first; waves declared in the same millisecond by id (stable, not… | `src/wave/wave-store.ts:280-290` |
| [`readWave`](#interface-readWave) | function | ×20 | ×37 | The wave's file. A missing wave is a `not_found` `FactoryError`; a log without its declaration an `Error` naming it. | `src/wave/wave-store.ts:269-274` |
| [`appendWaveEvents`](#interface-appendWaveEvents) | function | ×16 | ×26 | Appends events to an existing wave in one write under its log's lock. `events` may be a function of the wave's fold… | `src/wave/wave-store.ts:231-246` |
| [`findWave`](#interface-findWave) | function | ×14 | ×18 | The wave `name` names: its id or a unique prefix of it, else its tag (the newest wave carrying it that is not… | `src/wave/wave-store.ts:462-471` |
| [`planNameOf`](#interface-planNameOf) | function | ×12 | ×20 | The plan name of a store `&lt;repo dir>/&lt;plan name>`. | `src/wave/wave-store.ts:313-315` |
| [`pokeWave`](#interface-pokeWave) | function | ×9 | ×12 | Makes the wave's runner look at the wave: the marker, then a new runner with `env` (default `process.env`) unless a… | `src/wave/wave-store.ts:101-114` |
| [`noteToSupervisor`](#interface-noteToSupervisor) | function | ×7 | ×14 | The reviewer's `notify_supervisor`: one `note` event, which `notify.ts` turns into one notice to the wave's origin. | `src/wave/wave-store.ts:479-481` |
| [`appendWaveEvent`](#interface-appendWaveEvent) | function | ×6 | ×10 | Appends one event to an existing wave. Returns the event as written. | `src/wave/wave-store.ts:220-223` |
| [`liveWaveRunners`](#interface-liveWaveRunners) | function | ×6 | ×6 | The wave's live runner: the holder of its lock (`lockRunner`), named by the wave id; as a list. | `src/wave/wave-store.ts:126-129` |
| [`stopWaveRunners`](#interface-stopWaveRunners) | function | ×5 | ×5 | Ends the wave's runners (SIGTERM: the runner cancels its commands and lets the lock go). | `src/wave/wave-store.ts:132-134` |
| [`waveDir`](#interface-waveDir) | function | ×5 | ×6 | The wave's entry in `wavesDir()`: a link to its home. | `src/wave/wave-store.ts:59-61` |
| [`storeDependencies`](#interface-storeDependencies) | function | ×4 | ×4 | The plan store's dependencies: those of its most recently declared wave that has any; [] when none has. | `src/wave/wave-store.ts:324-328` |
| [`waveLockPath`](#interface-waveLockPath) | function | ×4 | ×6 | The wave runner's lock: whoever holds it is the wave's one runner. | `src/wave/wave-store.ts:73-75` |
| [`waveSlotDependencies`](#interface-waveSlotDependencies) | function | ×4 | ×4 | The `.deps` links of a wave's pi-slots: its declaration's dependencies as shared checkouts of its plan; undefined… | `src/wave/wave-store.ts:318-321` |
| [`lockWave`](#interface-lockWave) | function | ×3 | ×4 | Takes the wave runner's lock for this process: a `busy` FactoryError while a live runner holds it. | `src/wave/wave-store.ts:93-95` |
| [`waveRecords`](#interface-waveRecords) | function | ×3 | ×3 | The records of the wave's tasks (those it started and that were not removed). | `src/wave/wave-store.ts:474-476` |
| [`createWave`](#interface-createWave) | function | ×2 | ×4 | Makes a new wave's home with its log holding its declaration and its index entry, then links it from `wavesDir()`.… | `src/wave/wave-store.ts:206-217` |
| [`pokeWaveRunner`](#interface-pokeWaveRunner) | function | ×2 | ×3 | Pokes the wave's runner; a runner that cannot start is `failed`. | `src/wave/wave-store.ts:117-123` |
| [`readWaveSyncs`](#interface-readWaveSyncs) | function | ×2 | ×2 | Oldest first; [] when none. | `src/wave/wave-store.ts:264-266` |
| [`removeWave`](#interface-removeWave) | function | ×2 | ×2 | Removes the wave's link, its index entry, its runner log, its lock, its change and poke markers. Its home, tasks and… | `src/wave/wave-store.ts:433-444` |
| [`wavePath`](#interface-wavePath) | function | ×2 | ×5 |  | `src/wave/wave-store.ts:63-65` |
| [`wavePokePath`](#interface-wavePokePath) | function | ×2 | ×3 | The poke marker: present while a poke has not been looked at yet. | `src/wave/wave-store.ts:83-85` |
| [`waveReviewsDir`](#interface-waveReviewsDir) | function | ×2 | ×4 | The reviewer's sessions and patch files of the wave. | `src/wave/wave-store.ts:88-90` |
| [`wavesDir`](#interface-wavesDir) | function | ×2 | ×2 |  | `src/wave/wave-store.ts:47-49` |
| [`RECENT_WAVES_MS`](#interface-RECENT_WAVES_MS) | constant | ×1 | ×1 | How long a final wave, from its last write, stays in the default listing and in its repository's index. | `src/wave/wave-store.ts:144` |
| [`appendWaveSync`](#interface-appendWaveSync) | function | ×1 | ×1 |  | `src/wave/wave-store.ts:259-261` |
| [`clearPoke`](#interface-clearPoke) | function | ×1 | ×1 |  | `src/wave/wave-store.ts:136-138` |
| [`isWaveId`](#interface-isWaveId) | function | ×1 | ×1 |  | `src/wave/wave-store.ts:43-45` |
| [`readWaveFolds`](#interface-readWaveFolds) | function | ×1 | ×1 | The kept fold of every wave linked from `wavesDir()`: one read of its kept fold each while current. A dangling link is… | `src/wave/wave-store.ts:354-360` |
| [`WAVE_RUNNER_PATH`](#interface-WAVE_RUNNER_PATH) | constant | ×0 | ×0 | `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory. | `src/wave/wave-store.ts:38` |
| [`WaveFilter`](#interface-WaveFilter) | type | ×0 | ×0 | Which waves `listWaves` reads. | `src/wave/wave-store.ts:178` |
| [`WaveSync`](#interface-WaveSync) | interface | ×0 | ×0 | A move of the wave's branch its tasks sync to (contract target-sync). | `src/wave/wave-store.ts:249-255` |
| [`rebuildWaveState`](#interface-rebuildWaveState) | function | ×0 | ×0 | Replays the wave's whole log into its kept fold and index entry, for a script that rewrote the log underneath while… | `src/wave/wave-store.ts:450-456` |
| [`waveChangedPath`](#interface-waveChangedPath) | function | ×0 | ×0 | Rewritten empty after every append to the wave's log (`appendWaveEvents`): a watch of `wavesDir()` hears it. | `src/wave/wave-store.ts:78-80` |
| [`waveHome`](#interface-waveHome) | function | ×0 | ×0 | A new wave's home: `&lt;store>/run/waves/&lt;tag>/&lt;id 8>` when its plan's store exists, else `&lt;factory home>/homes/&lt;tag>/&lt;id… | `src/wave/wave-store.ts:52-56` |
| [`waveLogPath`](#interface-waveLogPath) | function | ×0 | ×0 | Where the detached runner of a wave writes its stdout and stderr. | `src/wave/wave-store.ts:68-70` |

<a id="interface-listWaves"></a>

**`listWaves`** · `src/wave/wave-store.ts:280-290` · function · ×27 files · ×36 uses

```ts
export async function listWaves(filter: WaveFilter = {}): Promise<WaveFile[]>
```

The waves `filter` chooses (`WaveFilter`), oldest first; waves declared in the same millisecond by id (stable, not
their declaration order), never in the varying order the directories are read in. A wave whose link dangles is left out.

<a id="interface-readWave"></a>

**`readWave`** · `src/wave/wave-store.ts:269-274` · function · ×20 files · ×37 uses

```ts
export async function readWave(id: string): Promise<WaveFile>
```

The wave's file. A missing wave is a `not_found` `FactoryError`; a log without its declaration an `Error` naming it.

<a id="interface-appendWaveEvents"></a>

**`appendWaveEvents`** · `src/wave/wave-store.ts:231-246` · function · ×16 files · ×26 uses

```ts
export async function appendWaveEvents(id: string, events: NewWaveEvent[] | ((fold: WaveFold) => NewWaveEvent[] | null | Promise<NewWaveEvent[] | null>)): Promise<WaveEvent[] | null>
```

Appends events to an existing wave in one write under its log's lock. `events` may be a function of the wave's fold
read under that lock (a compare-and-append): it returns the events, or null to append nothing; it may throw, and it
never appends to the same wave (it would wait on the lock it runs inside). Returns the events as written, null when
the function returned null.

<a id="interface-findWave"></a>

**`findWave`** · `src/wave/wave-store.ts:462-471` · function · ×14 files · ×18 uses

```ts
export async function findWave(name: string): Promise<WaveFile>
```

The wave `name` names: its id or a unique prefix of it, else its tag (the newest wave carrying it that is not
cancelled, as `after` resolves one). An id prefix wins over a tag: only a name no id starts with reads every wave.

<a id="interface-planNameOf"></a>

**`planNameOf`** · `src/wave/wave-store.ts:313-315` · function · ×12 files · ×20 uses

```ts
export function planNameOf(store: string): string
```

The plan name of a store `<repo dir>/<plan name>`.

<a id="interface-pokeWave"></a>

**`pokeWave`** · `src/wave/wave-store.ts:101-114` · function · ×9 files · ×12 uses

```ts
export async function pokeWave(id: string, env: RunnerEnv = process.env): Promise<boolean>
```

Makes the wave's runner look at the wave: the marker, then a new runner with `env` (default `process.env`) unless a
live one holds the wave's lock. Resolves with true when it started a runner.

<a id="interface-noteToSupervisor"></a>

**`noteToSupervisor`** · `src/wave/wave-store.ts:479-481` · function · ×7 files · ×14 uses

```ts
export async function noteToSupervisor(waveId: string, text: string, taskId: string | null, by?: "orchestrator" | "plan" | "plan_failed" | "retry", card?: FactoryCard, ask?: DecisionAsk): Promise<void>
```

The reviewer's `notify_supervisor`: one `note` event, which `notify.ts` turns into one notice to the wave's origin.

<a id="interface-appendWaveEvent"></a>

**`appendWaveEvent`** · `src/wave/wave-store.ts:220-223` · function · ×6 files · ×10 uses

```ts
export async function appendWaveEvent(id: string, event: NewWaveEvent): Promise<WaveEvent>
```

Appends one event to an existing wave. Returns the event as written.

<a id="interface-liveWaveRunners"></a>

**`liveWaveRunners`** · `src/wave/wave-store.ts:126-129` · function · ×6 files · ×6 uses

```ts
export async function liveWaveRunners(id: string): Promise<number[]>
```

The wave's live runner: the holder of its lock (`lockRunner`), named by the wave id; as a list.

<a id="interface-stopWaveRunners"></a>

**`stopWaveRunners`** · `src/wave/wave-store.ts:132-134` · function · ×5 files · ×5 uses

```ts
export function stopWaveRunners(id: string): Promise<void>
```

Ends the wave's runners (SIGTERM: the runner cancels its commands and lets the lock go).

<a id="interface-waveDir"></a>

**`waveDir`** · `src/wave/wave-store.ts:59-61` · function · ×5 files · ×6 uses

```ts
export function waveDir(id: string): string
```

The wave's entry in `wavesDir()`: a link to its home.

<a id="interface-storeDependencies"></a>

**`storeDependencies`** · `src/wave/wave-store.ts:324-328` · function · ×4 files · ×4 uses

```ts
export async function storeDependencies(store: string): Promise<WaveDependency[]>
```

The plan store's dependencies: those of its most recently declared wave that has any; [] when none has.

<a id="interface-waveLockPath"></a>

**`waveLockPath`** · `src/wave/wave-store.ts:73-75` · function · ×4 files · ×6 uses

```ts
export function waveLockPath(id: string): string
```

The wave runner's lock: whoever holds it is the wave's one runner.

<a id="interface-waveSlotDependencies"></a>

**`waveSlotDependencies`** · `src/wave/wave-store.ts:318-321` · function · ×4 files · ×4 uses

```ts
export function waveSlotDependencies(wave: Pick<WaveDeclaration, "plan" | "dependencies">): SlotDependencies | undefined
```

The `.deps` links of a wave's pi-slots: its declaration's dependencies as shared checkouts of its plan; undefined without a plan.

<a id="interface-lockWave"></a>

**`lockWave`** · `src/wave/wave-store.ts:93-95` · function · ×3 files · ×4 uses

```ts
export async function lockWave(id: string): Promise<void>
```

Takes the wave runner's lock for this process: a `busy` FactoryError while a live runner holds it.

<a id="interface-waveRecords"></a>

**`waveRecords`** · `src/wave/wave-store.ts:474-476` · function · ×3 files · ×3 uses

```ts
export async function waveRecords(id: string): Promise<TaskRecord[]>
```

The records of the wave's tasks (those it started and that were not removed).

<a id="interface-createWave"></a>

**`createWave`** · `src/wave/wave-store.ts:206-217` · function · ×2 files · ×4 uses

```ts
export async function createWave(declaration: WaveDeclaration): Promise<void>
```

Makes a new wave's home with its log holding its declaration and its index entry, then links it from `wavesDir()`. Throws when the wave exists.

<a id="interface-pokeWaveRunner"></a>

**`pokeWaveRunner`** · `src/wave/wave-store.ts:117-123` · function · ×2 files · ×3 uses

```ts
export async function pokeWaveRunner(id: string, env?: RunnerEnv): Promise<void>
```

Pokes the wave's runner; a runner that cannot start is `failed`.

<a id="interface-readWaveSyncs"></a>

**`readWaveSyncs`** · `src/wave/wave-store.ts:264-266` · function · ×2 files · ×2 uses

```ts
export async function readWaveSyncs(waveId: string): Promise<WaveSync[]>
```

Oldest first; [] when none.

<a id="interface-removeWave"></a>

**`removeWave`** · `src/wave/wave-store.ts:433-444` · function · ×2 files · ×2 uses

```ts
export async function removeWave(id: string): Promise<void>
```

Removes the wave's link, its index entry, its runner log, its lock, its change and poke markers. Its home, tasks and branch stay.

<a id="interface-wavePath"></a>

**`wavePath`** · `src/wave/wave-store.ts:63-65` · function · ×2 files · ×5 uses

```ts
export function wavePath(id: string): string
```

<a id="interface-wavePokePath"></a>

**`wavePokePath`** · `src/wave/wave-store.ts:83-85` · function · ×2 files · ×3 uses

```ts
export function wavePokePath(id: string): string
```

The poke marker: present while a poke has not been looked at yet.

<a id="interface-waveReviewsDir"></a>

**`waveReviewsDir`** · `src/wave/wave-store.ts:88-90` · function · ×2 files · ×4 uses

```ts
export function waveReviewsDir(id: string): string
```

The reviewer's sessions and patch files of the wave.

<a id="interface-wavesDir"></a>

**`wavesDir`** · `src/wave/wave-store.ts:47-49` · function · ×2 files · ×2 uses

```ts
export function wavesDir(): string
```

<a id="interface-RECENT_WAVES_MS"></a>

**`RECENT_WAVES_MS`** · `src/wave/wave-store.ts:144` · constant · ×1 files · ×1 uses

```ts
export const RECENT_WAVES_MS
```

How long a final wave, from its last write, stays in the default listing and in its repository's index.

<a id="interface-appendWaveSync"></a>

**`appendWaveSync`** · `src/wave/wave-store.ts:259-261` · function · ×1 files · ×1 uses

```ts
export async function appendWaveSync(waveId: string, sync: WaveSync): Promise<void>
```

<a id="interface-clearPoke"></a>

**`clearPoke`** · `src/wave/wave-store.ts:136-138` · function · ×1 files · ×1 uses

```ts
export async function clearPoke(id: string): Promise<void>
```

<a id="interface-isWaveId"></a>

**`isWaveId`** · `src/wave/wave-store.ts:43-45` · function · ×1 files · ×1 uses

```ts
export function isWaveId(id: string): boolean
```

<a id="interface-readWaveFolds"></a>

**`readWaveFolds`** · `src/wave/wave-store.ts:354-360` · function · ×1 files · ×1 uses

```ts
export async function readWaveFolds(): Promise<WaveFold[]>
```

The kept fold of every wave linked from `wavesDir()`: one read of its kept fold each while current. A dangling link is left out.

<a id="interface-WAVE_RUNNER_PATH"></a>

**`WAVE_RUNNER_PATH`** · `src/wave/wave-store.ts:38` · constant · ×0 files · ×0 uses

```ts
export const WAVE_RUNNER_PATH
```

`import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory.

<a id="interface-WaveFilter"></a>

**`WaveFilter`** · `src/wave/wave-store.ts:178` · type · ×0 files · ×0 uses

```ts
export type WaveFilter
```

Which waves `listWaves` reads.
- `scope`: `open` the index's open waves, `recent` (default) those and the final ones last written within `RECENT_WAVES_MS`,
  `all` every wave linked from `wavesDir()`
- `plan`, `ids`: those waves whatever `scope` says; `repo`, `tag` (and `plan`, `ids` when both are given) narrow

<a id="interface-WaveSync"></a>

**`WaveSync`** · `src/wave/wave-store.ts:249-255` · interface · ×0 files · ×0 uses

```ts
export interface WaveSync
```

A move of the wave's branch its tasks sync to (contract target-sync).

<a id="interface-rebuildWaveState"></a>

**`rebuildWaveState`** · `src/wave/wave-store.ts:450-456` · function · ×0 files · ×0 uses

```ts
export async function rebuildWaveState(id: string): Promise<WaveFold>
```

Replays the wave's whole log into its kept fold and index entry, for a script that rewrote the log underneath while
nothing appends to it (`scripts/migrate-wave-specifications.ts`). Returns the fold.

<a id="interface-waveChangedPath"></a>

**`waveChangedPath`** · `src/wave/wave-store.ts:78-80` · function · ×0 files · ×0 uses

```ts
export function waveChangedPath(id: string): string
```

Rewritten empty after every append to the wave's log (`appendWaveEvents`): a watch of `wavesDir()` hears it.

<a id="interface-waveHome"></a>

**`waveHome`** · `src/wave/wave-store.ts:52-56` · function · ×0 files · ×0 uses

```ts
export function waveHome(wave: { id: string; tag: string; plan: string | null }): string
```

A new wave's home: `<store>/run/waves/<tag>/<id 8>` when its plan's store exists, else `<factory home>/homes/<tag>/<id 8>`.

<a id="interface-waveLogPath"></a>

**`waveLogPath`** · `src/wave/wave-store.ts:68-70` · function · ×0 files · ×0 uses

```ts
export function waveLogPath(id: string): string
```

Where the detached runner of a wave writes its stdout and stderr.
