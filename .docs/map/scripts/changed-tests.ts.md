# `scripts/changed-tests.ts`

The test gate: runs the test files repo-map says a change can affect (or all), one bun test per file, with flaky rerun.

Reads the changed paths from the file named by $FACTORY_CHANGED and asks repo-map's `affectedTests` which test files they can affect; runs every test (src/scenarios/ excluded) on --all, unset variables, repo-map's `all` or a repo-map failure, and none on an empty answer. Runs each file via `nice -n 10 bun test` N at once, reruns a failed file once alone (passes as flaky), prints first error lines and writes full output to a temp log. Prints the selection line `factory-tests: <selected>/<total>` or `factory-tests: all <reason>` just before the gate helper's rerun trailer, which stays the last line.

Consumes:
- FACTORY_BASE, FACTORY_CHANGED (contract task-gate-env), FACTORY_TEST_JOBS env
- affectedTests from repo-map (contract repo-map-affected-tests)
- git (ls-files for the full test list)
- rerunsTrailer from src/task/gates.ts
- CommandRunner from src/base/run.ts
- SCENARIOS_DIR from src/release.ts

Provides:
- task_gates and merge_gates command in factory.yaml
- allTests, jobCount, runFiles, firstErrorLines, gateMarks exports for tests

Invariants:
- The trailer must be the output's last line; the selection line comes right before it
- A repo-map failure never yields an empty selection: every test runs
- FACTORY_BASE and FACTORY_CHANGED are deleted from the env before tests start
- Only existing non-scenario tests run, so selected <= total
- Scenarios never run here

## Directory

- [`scripts/`](../scripts.md)

## Imports

- [`src/base/run.ts`](../src/base/run.ts.md)
- [`src/release.ts`](../src/release.ts.md)
- [`src/task/gates.ts`](../src/task/gates.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`FileResult`](#interface-FileResult) | interface | ×0 | ×0 | `leftProcess`: a process the file's run left behind still held its output when the run exited. | `scripts/changed-tests.ts:65` |
| [`allTests`](#interface-allTests) | function | ×0 | ×0 |  | `scripts/changed-tests.ts:39-41` |
| [`firstErrorLines`](#interface-firstErrorLines) | function | ×0 | ×0 | The first failure's opening lines in one file's `bun test` output, blank lines dropped; from the output's start when no… | `scripts/changed-tests.ts:102-111` |
| [`gateMarks`](#interface-gateMarks) | function | ×0 | ×0 | The gate helper's trailer (`innerReruns`): the files that passed only alone (`flaky`) and those that failed alone too… | `scripts/changed-tests.ts:114-116` |
| [`jobCount`](#interface-jobCount) | function | ×0 | ×0 | How many test files run at once: `FACTORY_TEST_JOBS`, else every core (a single test slot by default on small machines,… | `scripts/changed-tests.ts:59-62` |
| [`runFiles`](#interface-runFiles) | function | ×0 | ×0 | Runs `files`, one `bun test` process per file, `jobs` at once and at low priority, the larger files first. A file that… | `scripts/changed-tests.ts:73-99` |

<a id="interface-FileResult"></a>

**`FileResult`** · `scripts/changed-tests.ts:65` · interface · ×0 files · ×0 uses

```ts
export interface FileResult
```

`leftProcess`: a process the file's run left behind still held its output when the run exited.

<a id="interface-allTests"></a>

**`allTests`** · `scripts/changed-tests.ts:39-41` · function · ×0 files · ×0 uses

```ts
export function allTests(root: string): string[]
```

<a id="interface-firstErrorLines"></a>

**`firstErrorLines`** · `scripts/changed-tests.ts:102-111` · function · ×0 files · ×0 uses

```ts
export function firstErrorLines(output: string): string[]
```

The first failure's opening lines in one file's `bun test` output, blank lines dropped; from the output's start when no failure is marked.

<a id="interface-gateMarks"></a>

**`gateMarks`** · `scripts/changed-tests.ts:114-116` · function · ×0 files · ×0 uses

```ts
export function gateMarks(results: readonly FileResult[], flaky: readonly string[]): string | null
```

The gate helper's trailer (`innerReruns`): the files that passed only alone (`flaky`) and those that failed alone too (`reran`); null when none reran.

<a id="interface-jobCount"></a>

**`jobCount`** · `scripts/changed-tests.ts:59-62` · function · ×0 files · ×0 uses

```ts
export function jobCount(env: Record<string, string | undefined>, cores: number): number
```

How many test files run at once: `FACTORY_TEST_JOBS`, else every core (a single test slot by default on small machines, the files run under `nice`).

<a id="interface-runFiles"></a>

**`runFiles`** · `scripts/changed-tests.ts:73-99` · function · ×0 files · ×0 uses

```ts
export async function runFiles(root: string, files: string[], jobs: number): Promise<{ results: FileResult[]; flaky: string[] }>
```

Runs `files`, one `bun test` process per file, `jobs` at once and at low priority, the larger files first.
A file that fails is run once more alone after the others: passing then, it passes and is named flaky (a test that
only fails beside others is a timing problem, not a broken change).
A file's run ends when its `bun test` exits, not when a process it left behind lets go of the output.
