# `src`

?

## Parent

- [`.`](../module-map.md)

## Contents

| Name                                              | Description |
| ------------------------------------------------- | --- |
| [`actions/`](src/actions.md)                      | ? |
| [`agents/`](src/agents.md)                        | ? |
| [`base/`](src/base.md)                            | ? |
| [`notify/`](src/notify.md)                        | ? |
| [`pi/`](src/pi.md)                                | ? |
| [`plan/`](src/plan.md)                            | ? |
| [`pool/`](src/pool.md)                            | ? |
| [`scenarios/`](src/scenarios.md)                  | ? |
| [`stats/`](src/stats.md)                          | ? |
| [`task/`](src/task.md)                            | ? |
| [`views/`](src/views.md)                          | ? |
| [`wave/`](src/wave.md)                            | ? |
| [`workspace/`](src/workspace.md)                  | ? |
| [`agent-call.ts`](src/agent-call.ts.md)           | CLI entry that runs one factory agent tool for a t3 thread or bound supervisor thread, by engine session id. |
| [`answer-samples.ts`](src/answer-samples.ts.md)   | Generated sample answer of every published action (waves, brainstorm, plans, insights, workspaces). |
| [`answer-shapes.json`](src/answer-shapes.json.md) | Generated key-path -> type map of each published answer, with its version; detects breaking changes. |
| [`answers.ts`](src/answers.ts.md)                 | Closed set of published answer types and shared enumerations (tiers, roles, states, views); imports nothing. |
| [`cli.ts`](src/cli.ts.md)                         | `factory` CLI: parses args, calls callAction, prints agent text or JSON; also --tool, --call, --view, --tool-spec, slot. |
| [`core.ts`](src/core.ts.md)                       | The one module clients import: re-exports ACTIONS, callAction, FactoryError and view types. |
| [`release.ts`](src/release.ts.md)                 | Release promotion, rollback and status: the current factory code is releases/current, moved only by promote. |
| [`test-preload.ts`](src/test-preload.ts.md)       | Test preload: fake systemd-run on PATH, private agent dir and memory-store root, 30 s timeout, no role env. |

## Entry points

- [`src/agent-call.ts`](src/agent-call.ts.md) — Per-tool-call child of the t3 tool server

## Imported by

- [`scripts/`](scripts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`writeAtomic`](src/base/util.ts.md#interface-writeAtomic) | re-export | ×2 | ×2 |  | `src/base/util.ts:14` |
| [`AnswerShapes`](src/views/view-fixtures.ts.md#interface-AnswerShapes) | type | ×1 | ×1 | The shape file `answer-shapes.json`: one shape per action. | `src/views/view-fixtures.ts:512` |
| [`CommandRunner`](src/base/run.ts.md#interface-CommandRunner) | class | ×1 | ×1 |  | `src/base/run.ts:158-188` |
| [`SCENARIOS_DIR`](src/release.ts.md#interface-SCENARIOS_DIR) | constant | ×1 | ×1 | The end-to-end scenario tests, relative to the repository. | `src/release.ts:152` |
| [`SETTINGS`](src/base/settings.ts.md#interface-SETTINGS) | constant | ×1 | ×2 | Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it. | `src/base/settings.ts:40-71` |
| [`WaveTable`](src/answers.ts.md#interface-WaveTable) | interface | ×1 | ×1 |  | `src/answers.ts:482-494` |
| [`answerSamples`](src/views/view-fixtures.ts.md#interface-answerSamples) | function | ×1 | ×1 | One full answer of each published action, over one fixture brainstorm, plan, waves and workspaces. | `src/views/view-fixtures.ts:497-507` |
| [`computeWaveTable`](src/wave/wave-table.ts.md#interface-computeWaveTable) | function | ×1 | ×1 | The table of the wave as `look` shows it, computed now. | `src/wave/wave-table.ts:52-81` |
| [`factoryHome`](src/base/settings.ts.md#interface-factoryHome) | function | ×1 | ×3 |  | `src/base/settings.ts:232-234` |
| [`ifMissing`](src/base/util.ts.md#interface-ifMissing) | re-export | ×1 | ×1 |  | `src/base/util.ts:14` |
| [`isWaveId`](src/wave/wave-store.ts.md#interface-isWaveId) | function | ×1 | ×1 |  | `src/wave/wave-store.ts:43-45` |
| [`lookWave`](src/wave/wave-views.ts.md#interface-lookWave) | function | ×1 | ×1 | The wave `id` as clients see it: its fold, its tasks' states and usage, whether its runner lives, its agents and runs.… | `src/wave/wave-views.ts:156-216` |
| [`readWave`](src/wave/wave-store.ts.md#interface-readWave) | function | ×1 | ×1 | The wave's file. A missing wave is a `not_found` `FactoryError`; a log without its declaration an `Error` naming it. | `src/wave/wave-store.ts:269-274` |
| [`regeneratedShapes`](src/views/view-fixtures.ts.md#interface-regeneratedShapes) | function | ×1 | ×1 | The shape file after regenerating it from the samples' shapes (contract `answer-version`): | `src/views/view-fixtures.ts:543-551` |
| [`rerunsTrailer`](src/task/gates.ts.md#interface-rerunsTrailer) | function | ×1 | ×1 | The trailer line of a step that reran `flaky` (passed then) and `reran` (failed again) itself; null when it reran… | `src/task/gates.ts:102-104` |
| [`sampleShapes`](src/views/view-fixtures.ts.md#interface-sampleShapes) | function | ×1 | ×1 | The shape of each published sample, as JSON carries it; a `workspaces.get` view carries no version of its own. | `src/views/view-fixtures.ts:531-535` |
| [`waveDir`](src/wave/wave-store.ts.md#interface-waveDir) | function | ×1 | ×2 | The wave's entry in `wavesDir()`: a link to its home. | `src/wave/wave-store.ts:59-61` |
| [`wavePath`](src/wave/wave-store.ts.md#interface-wavePath) | function | ×1 | ×3 |  | `src/wave/wave-store.ts:63-65` |
| [`wavesDir`](src/wave/wave-store.ts.md#interface-wavesDir) | function | ×1 | ×1 |  | `src/wave/wave-store.ts:47-49` |
| [`withLock`](src/base/lock.ts.md#interface-withLock) | re-export | ×1 | ×1 |  | `src/base/lock.ts:18` |

**`writeAtomic`** · `src/base/util.ts:14` · re-export · ×2 files · ×2 uses

**`AnswerShapes`** · `src/views/view-fixtures.ts:512` · type · ×1 files · ×1 uses

```ts
export type AnswerShapes
```

The shape file `answer-shapes.json`: one shape per action.

**`CommandRunner`** · `src/base/run.ts:158-188` · class · ×1 files · ×1 uses

```ts
export class CommandRunner
```

**`SCENARIOS_DIR`** · `src/release.ts:152` · constant · ×1 files · ×1 uses

```ts
export const SCENARIOS_DIR
```

The end-to-end scenario tests, relative to the repository.

**`SETTINGS`** · `src/base/settings.ts:40-71` · constant · ×1 files · ×2 uses

```ts
export const SETTINGS: Record<string, { schema: Schema; default?: unknown; scopes: Scope[] }>
```

Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it.

**`WaveTable`** · `src/answers.ts:482-494` · interface · ×1 files · ×1 uses

```ts
export interface WaveTable
```

**`answerSamples`** · `src/views/view-fixtures.ts:497-507` · function · ×1 files · ×1 uses

```ts
export function answerSamples(): AnswerSamples
```

One full answer of each published action, over one fixture brainstorm, plan, waves and workspaces.

**`computeWaveTable`** · `src/wave/wave-table.ts:52-81` · function · ×1 files · ×1 uses

```ts
export async function computeWaveTable(look: WaveLook): Promise<WaveTable>
```

The table of the wave as `look` shows it, computed now.

**`factoryHome`** · `src/base/settings.ts:232-234` · function · ×1 files · ×3 uses

```ts
export function factoryHome(): string
```

**`ifMissing`** · `src/base/util.ts:14` · re-export · ×1 files · ×1 uses

**`isWaveId`** · `src/wave/wave-store.ts:43-45` · function · ×1 files · ×1 uses

```ts
export function isWaveId(id: string): boolean
```

**`lookWave`** · `src/wave/wave-views.ts:156-216` · function · ×1 files · ×1 uses

```ts
export async function lookWave(id: string, all?: readonly WaveFile[], read: ListingReads = {}): Promise<WaveLook>
```

The wave `id` as clients see it: its fold, its tasks' states and usage, whether its runner lives, its agents and
runs. `all`: every wave, read already (else they are read); `read`: a listing's shared reads.

**`readWave`** · `src/wave/wave-store.ts:269-274` · function · ×1 files · ×1 uses

```ts
export async function readWave(id: string): Promise<WaveFile>
```

The wave's file. A missing wave is a `not_found` `FactoryError`; a log without its declaration an `Error` naming it.

**`regeneratedShapes`** · `src/views/view-fixtures.ts:543-551` · function · ×1 files · ×1 uses

```ts
export function regeneratedShapes(committed: AnswerShapes, fresh: AnswerShapes): AnswerShapes
```

The shape file after regenerating it from the samples' shapes (contract `answer-version`):
- Same version: the committed paths stay as they are, so a removed or retyped path keeps failing the check; new paths are added
- Raised version, or an action not committed yet: the samples' shape replaces the entry
- Lowered version: refused

**`rerunsTrailer`** · `src/task/gates.ts:102-104` · function · ×1 files · ×1 uses

```ts
export function rerunsTrailer(flaky: readonly string[], reran: readonly string[]): string | null
```

The trailer line of a step that reran `flaky` (passed then) and `reran` (failed again) itself; null when it reran nothing.

**`sampleShapes`** · `src/views/view-fixtures.ts:531-535` · function · ×1 files · ×1 uses

```ts
export function sampleShapes(samples: AnswerSamples): AnswerShapes
```

The shape of each published sample, as JSON carries it; a `workspaces.get` view carries no version of its own.

**`waveDir`** · `src/wave/wave-store.ts:59-61` · function · ×1 files · ×2 uses

```ts
export function waveDir(id: string): string
```

The wave's entry in `wavesDir()`: a link to its home.

**`wavePath`** · `src/wave/wave-store.ts:63-65` · function · ×1 files · ×3 uses

```ts
export function wavePath(id: string): string
```

**`wavesDir`** · `src/wave/wave-store.ts:47-49` · function · ×1 files · ×1 uses

```ts
export function wavesDir(): string
```

**`withLock`** · `src/base/lock.ts:18` · re-export · ×1 files · ×1 uses
