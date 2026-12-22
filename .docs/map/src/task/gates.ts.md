# `src/task/gates.ts`

The one gate runner: runs gate commands in order on a tree with slot queueing, one rerun and flaky detection.

`runGates(list, tree)` runs each command holding a slot (gates queue for steps in `tree.gatesQueue`, else the test queue) up to the first failing one and returns steps, a verdict (passed/flaky/failed/infra) and the failing step with its whole output. A failed step reruns once; fail-then-pass counts as passed and flaky. Round gates, merge gates, a wave's suite and the gate proof all use it; a task gate run (tree `base` set) also gives each step `FACTORY_BASE` and `FACTORY_CHANGED` and records the step's test selection line (contract task-gate-env). Every run with a step records one gate fact (contract run-facts) for the caller's `recordAs`.

Consumes:
- slotPool/withSlot (pool/test-slots.ts)
- refreshSlotPackages (pool/pi-slots-folder.ts)
- INFRA_EXIT, OUTPUT_TAIL_CHARS, passed (task/state.ts)
- git, removeUntracked, worktreeChangedPaths (base/git.ts), Exec/CommandResult (base/run.ts)
- recordRunFact, GateFact (base/run-facts.ts)

Provides:
- runGates, gateStep, GateRun, GateStep, GateTree, GateVerdict
- GateRecord: kind, wave, plan and task key a gate fact names; required on every GateTree
- rerunsTrailer, innerReruns, RERUNS_MARK, failingTests
- testCounts: tests run and failed from the last summary line (bun `N fail`/`Ran N tests across`, or `N passed`/`N failed`)
- TestSelection ({selected, total} | {all: reason}), testSelection (parser), selectionText (`12/103` or `all: <reason>`)

Invariants:
- A run with at least one step first refreshes the packages of its root when that is a pi-slot folder; a non-slot root is left alone
- No rerun after exit INFRA_EXIT (75), a kill or a timeout, nor when the step's last output line is a `gate-reruns:` trailer (it reran itself) or stop() is true
- Verdict `infra` only for exit 75 without a kill
- Throws only for an empty root, its own git failure or a failed package refresh: a failing command is a verdict
- With `clean`, untracked files are removed after the steps even on failure
- At most 20 names recorded per step
- With `base`: before each step, FACTORY_BASE = full sha of base and FACTORY_CHANGED = a temp file outside the worktree listing changed paths, removed after the step; any failure computing them sets neither and the step runs unchanged
- Without `base` (merge_gates, gate proof) a step gets neither variable and records no selection
- Selection: parsed from the step's whole last-run output, not the stored tail; the last line matching `factory-tests: <n>/<m>` (n <= m) or `factory-tests: all <non-empty reason>` from line start wins; it never changes the verdict
- Gate fact: written only for a run with at least one step; queuedAt at the run's start, startedAt when a step first got its slot (endedAt when none did); test counts are read from each step's output tail and summed; a killed step's exit is -1; recording never throws

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/pool/test-slots.ts`](../pool/test-slots.ts.md)
- [`src/task/state.ts`](state.ts.md)

## Imported by

- [`scripts/changed-tests.ts`](../../scripts/changed-tests.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/pipeline.ts`](pipeline.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/task-views.ts`](task-views.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/task-detail.ts`](../views/task-detail.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-review.ts`](../wave/wave-review.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`GateStep`](#interface-GateStep) | interface | ×4 | ×9 |  | `src/task/gates.ts:29-41` |
| [`runGates`](#interface-runGates) | function | ×4 | ×4 | Runs the gates of `list` on `tree` up to the first failing one; a run with a step leaves its gate fact. | `src/task/gates.ts:201-211` |
| [`TestSelection`](#interface-TestSelection) | type | ×3 | ×3 | What a step said it ran: `selected` of `total` test files, or every test for `all`, the reason. | `src/task/gates.ts:44` |
| [`selectionText`](#interface-selectionText) | function | ×3 | ×3 | A selection for reading: `12/103` or `all: &lt;reason>`. | `src/task/gates.ts:68-70` |
| [`GateRecord`](#interface-GateRecord) | type | ×2 | ×3 | Whose gate run it is, as its gate fact names it (contract run-facts). | `src/task/gates.ts:80` |
| [`failingTests`](#interface-failingTests) | function | ×2 | ×2 | The failing test names in a run's output, at most `MAX_NAMES`, in order and without repeats. | `src/task/gates.ts:133-144` |
| [`GateRun`](#interface-GateRun) | interface | ×1 | ×2 |  | `src/task/gates.ts:72-77` |
| [`GateTree`](#interface-GateTree) | interface | ×1 | ×1 |  | `src/task/gates.ts:82-96` |
| [`gateStep`](#interface-gateStep) | function | ×1 | ×1 | A command's result as a gate step (`flaky` null: it did not pass on a rerun). | `src/task/gates.ts:234-238` |
| [`innerReruns`](#interface-innerReruns) | function | ×1 | ×1 | What the output's last line, its trailer (`rerunsTrailer`), says the step reran: `flaky` (passed then), `failing`… | `src/task/gates.ts:110-124` |
| [`rerunsTrailer`](#interface-rerunsTrailer) | function | ×1 | ×1 | The trailer line of a step that reran `flaky` (passed then) and `reran` (failed again) itself; null when it reran… | `src/task/gates.ts:102-104` |
| [`GateVerdict`](#interface-GateVerdict) | type | ×0 | ×0 |  | `src/task/gates.ts:27` |
| [`RERUNS_MARK`](#interface-RERUNS_MARK) | constant | ×0 | ×0 | The trailer `gate-reruns: {"flaky": [...], "reran": [...]}`: names the step reran itself, passing then (`flaky`) or… | `src/task/gates.ts:99` |
| [`testCounts`](#interface-testCounts) | function | ×0 | ×0 | The tests the last summary line of `output` counts; null without one. | `src/task/gates.ts:154-169` |
| [`testSelection`](#interface-testSelection) | function | ×0 | ×0 | The last valid selection line of `output`; null without one. | `src/task/gates.ts:50-65` |

<a id="interface-GateStep"></a>

**`GateStep`** · `src/task/gates.ts:29-41` · interface · ×4 files · ×9 uses

```ts
export interface GateStep
```

<a id="interface-runGates"></a>

**`runGates`** · `src/task/gates.ts:201-211` · function · ×4 files · ×4 uses

```ts
export async function runGates(list: readonly string[][], tree: GateTree): Promise<GateRun>
```

Runs the gates of `list` on `tree` up to the first failing one; a run with a step leaves its gate fact.

<a id="interface-TestSelection"></a>

**`TestSelection`** · `src/task/gates.ts:44` · type · ×3 files · ×3 uses

```ts
export type TestSelection
```

What a step said it ran: `selected` of `total` test files, or every test for `all`, the reason.

<a id="interface-selectionText"></a>

**`selectionText`** · `src/task/gates.ts:68-70` · function · ×3 files · ×3 uses

```ts
export function selectionText(selection: TestSelection): string
```

A selection for reading: `12/103` or `all: <reason>`.

<a id="interface-GateRecord"></a>

**`GateRecord`** · `src/task/gates.ts:80` · type · ×2 files · ×3 uses

```ts
export type GateRecord
```

Whose gate run it is, as its gate fact names it (contract run-facts).

<a id="interface-failingTests"></a>

**`failingTests`** · `src/task/gates.ts:133-144` · function · ×2 files · ×2 uses

```ts
export function failingTests(output: string): string[]
```

The failing test names in a run's output, at most `MAX_NAMES`, in order and without repeats.

<a id="interface-GateRun"></a>

**`GateRun`** · `src/task/gates.ts:72-77` · interface · ×1 files · ×2 uses

```ts
export interface GateRun
```

<a id="interface-GateTree"></a>

**`GateTree`** · `src/task/gates.ts:82-96` · interface · ×1 files · ×1 uses

```ts
export interface GateTree
```

<a id="interface-gateStep"></a>

**`gateStep`** · `src/task/gates.ts:234-238` · function · ×1 files · ×1 uses

```ts
export function gateStep(argv: string[], result: CommandResult, flaky: string[] | null = null): GateStep
```

A command's result as a gate step (`flaky` null: it did not pass on a rerun).

<a id="interface-innerReruns"></a>

**`innerReruns`** · `src/task/gates.ts:110-124` · function · ×1 files · ×1 uses

```ts
export function innerReruns(output: string): { flaky: string[]; failing: string[]; reran: boolean }
```

What the output's last line, its trailer (`rerunsTrailer`), says the step reran: `flaky` (passed then), `failing`
(failed again), `reran` whether it reran anything.

<a id="interface-rerunsTrailer"></a>

**`rerunsTrailer`** · `src/task/gates.ts:102-104` · function · ×1 files · ×1 uses

```ts
export function rerunsTrailer(flaky: readonly string[], reran: readonly string[]): string | null
```

The trailer line of a step that reran `flaky` (passed then) and `reran` (failed again) itself; null when it reran nothing.

<a id="interface-GateVerdict"></a>

**`GateVerdict`** · `src/task/gates.ts:27` · type · ×0 files · ×0 uses

```ts
export type GateVerdict
```

<a id="interface-RERUNS_MARK"></a>

**`RERUNS_MARK`** · `src/task/gates.ts:99` · constant · ×0 files · ×0 uses

```ts
export const RERUNS_MARK
```

The trailer `gate-reruns: {"flaky": [...], "reran": [...]}`: names the step reran itself, passing then (`flaky`) or failing again (`reran`).

<a id="interface-testCounts"></a>

**`testCounts`** · `src/task/gates.ts:154-169` · function · ×0 files · ×0 uses

```ts
export function testCounts(output: string): { run: number; failed: number } | null
```

The tests the last summary line of `output` counts; null without one.

<a id="interface-testSelection"></a>

**`testSelection`** · `src/task/gates.ts:50-65` · function · ×0 files · ×0 uses

```ts
export function testSelection(output: string): TestSelection | null
```

The last valid selection line of `output`; null without one.
