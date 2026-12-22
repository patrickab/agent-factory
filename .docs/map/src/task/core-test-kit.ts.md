# `src/task/core-test-kit.ts`

Shared test fixture: scratch dir, scripted fake `pi` (json and pi-slot rpc modes), real git repos and wave/plan helpers.

`useCoreFixture()` (once per test file) makes a scratch dir with a fake `pi` script on PATH, a fresh case dir and env per test (HOME, MEMORY_STORE_ROOT, FAKE_PI_LOG, FACTORY_PI_SLOTS=64, git identity, models.yaml), and stops wave runners, task runners and pi-slot hosts after each test. The embedded fake pi plays coder/documenter, scout, reviewer/orchestrator, architect and committer roles in `--mode json` or as a pi-slot host's warm rpc pi, steered by FAKE_PI_* environment knobs and noting calls to FAKE_PI_LOG. Also helpers to make repos, commit repo settings, start tasks/waves, seed plan stores and brainstorms, and fixed ids.

Consumes:
- callAction and FactoryError (src/core.ts)
- launch.ts liveRunners/stopRunners, wave-store (incl. planNameOf), pi-slots lookPiSlots, plan-store, brainstorm
- settings loadDefaults/factoryHome; answers.ts StoredSettings; the preload src/test-preload.ts that sets MEMORY_STORE_ROOT

Provides:
- useCoreFixture, caseTests, writeFakePi, noted/prompts, makeRepo, git, GIT_ENV, until, startTask, restingTask, registeredRepo, startWave, approvedPlanStore, startPlanStore
- commitSettings(repo, settings): the one way tests set a repo's settings, a commit of factory.yaml's whole `settings` section on the checked-out `main` (other keys kept)
- removeHome (also used by the wave test kit), stopPiSlotHosts, restoreEnv, fakeRecord/writeSession/TASK_ENTRY/TASK_AGENTS, assignAgentValues, id helpers

Invariants:
- Throws at import when the factory home or memory-store root is outside the temp dir (run tests from the repo root so the preload applies)
- commitSettings throws unless `main` is checked out: the factory reads settings from the default branch only
- The fake pi ends itself once its test's home (dir of FAKE_PI_LOG) is gone
- Helpers read the running file's fixture: only call them inside its tests
- PATH never holds a directory with agent-worktree
- removeHome kills every process naming the home, restores write bits and only then removes it
- The fake pi calls the real extension's tools as Pi does, with a ctx holding sessionManager.getSessionId() (the table's Pi adapter reads it)
- A JSON $FAKE_ORCHESTRATION is orchestration_done's params ({text, audience} entries, a plain string counts as internal); the fake emits the closing the real tool gives, with its own copy of the field-to-section mapping

State:
- Module-level scratch, testPath, caseDir, caseCount and a serial counter in AsyncLocalStorage

Facts:
- The fake committer answers $FAKE_COMMIT_ANSWER (default a valid conventional message) as one assistant message costing 0.05

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/core.ts`](../core.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/scenarios/scenario-kit.ts`](../scenarios/scenario-kit.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`git`](#interface-git) | function | ×2 | ×19 |  | `src/task/core-test-kit.ts:489-491` |
| [`removeHome`](#interface-removeHome) | function | ×2 | ×2 | Stops every process whose command line holds `home` (a unique temporary directory), then removes it. | `src/task/core-test-kit.ts:456-481` |
| [`stopPiSlotHosts`](#interface-stopPiSlotHosts) | function | ×2 | ×2 | Stops the host of every pi-slot of the test's home: a host keeps the environment of the case that started it. | `src/task/core-test-kit.ts:445-453` |
| [`GIT_ENV`](#interface-GIT_ENV) | constant | ×1 | ×1 | The git identity and config every fixture runs git with. | `src/task/core-test-kit.ts:383-390` |
| [`TASK_ENTRY`](#interface-TASK_ENTRY) | constant | ×1 | ×2 |  | `src/task/core-test-kit.ts:605` |
| [`caseDigits`](#interface-caseDigits) | constant | ×1 | ×2 | `n` as the last group of an id: 12 digits. | `src/task/core-test-kit.ts:366` |
| [`caseSerial`](#interface-caseSerial) | constant | ×1 | ×5 | The running test's serial, 1 and up; 0 outside a `caseTests` body. | `src/task/core-test-kit.ts:363` |
| [`caseTests`](#interface-caseTests) | function | ×1 | ×2 | A `test` whose body (after `setup`, when given) runs in a scope of its own. | `src/task/core-test-kit.ts:369-380` |
| [`restoreEnv`](#interface-restoreEnv) | function | ×1 | ×1 | Sets the environment back to `saved`: a variable set since is removed. | `src/task/core-test-kit.ts:484-487` |
| [`until`](#interface-until) | function | ×1 | ×1 |  | `src/task/core-test-kit.ts:516-522` |
| [`writeFakePi`](#interface-writeFakePi) | function | ×1 | ×1 | Writes the fake `pi` into `bin` (put it first on PATH). | `src/task/core-test-kit.ts:340-344` |
| [`ID_1`](#interface-ID_1) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:580` |
| [`ID_2`](#interface-ID_2) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:581` |
| [`ID_3`](#interface-ID_3) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:582` |
| [`Listing`](#interface-Listing) | type | ×0 | ×0 |  | `src/task/core-test-kit.ts:650` |
| [`RUN`](#interface-RUN) | constant | ×0 | ×0 | Part of every fixed id and session id here: a concurrent test run (another worktree) never matches these runners. | `src/task/core-test-kit.ts:579` |
| [`SeededSpecification`](#interface-SeededSpecification) | type | ×0 | ×0 | The fields of a seeded specification record; the record's defaults for the others (`repo` "": the brainstorm's own). | `src/task/core-test-kit.ts:658` |
| [`TAG`](#interface-TAG) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:622` |
| [`TASK_AGENTS`](#interface-TASK_AGENTS) | constant | ×0 | ×0 | The launches of a test task's agents. | `src/task/core-test-kit.ts:603` |
| [`approvedPlanStore`](#interface-approvedPlanStore) | function | ×0 | ×0 | A plan store of `repo` with its plan record and `specifications` in `repo`'s brainstorm, as the approval leaves them;… | `src/task/core-test-kit.ts:665-674` |
| [`assignAgentValues`](#interface-assignAgentValues) | function | ×0 | ×0 | Gives a pi extension in this process `values` as its agent values (an assignment file); returns the undo. | `src/task/core-test-kit.ts:399-411` |
| [`caseDir`](#interface-caseDir) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:395` |
| [`commitSettings`](#interface-commitSettings) | function | ×0 | ×0 | Commits `settings` as the whole `settings` section of `factory.yaml` on `repo`'s checked-out `main`, where the factory… | `src/task/core-test-kit.ts:506-514` |
| [`expectError`](#interface-expectError) | function | ×0 | ×0 |  | `src/task/core-test-kit.ts:574-576` |
| [`failure`](#interface-failure) | function | ×0 | ×0 | The `FactoryError` `promise` rejects with. | `src/task/core-test-kit.ts:565-572` |
| [`fakeRecord`](#interface-fakeRecord) | function | ×0 | ×0 |  | `src/task/core-test-kit.ts:584-599` |
| [`getWave`](#interface-getWave) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:635` |
| [`makeRepo`](#interface-makeRepo) | function | ×0 | ×0 | A repo on `main` with one commit, `factory.yaml` in it unless `withConfig` is false. | `src/task/core-test-kit.ts:494-503` |
| [`noted`](#interface-noted) | function | ×0 | ×0 | What the fake `pi`s of this test noted of `kind`, oldest first. | `src/task/core-test-kit.ts:347-354` |
| [`prompts`](#interface-prompts) | constant | ×0 | ×0 | The prompts the task's Pis got, oldest first. | `src/task/core-test-kit.ts:357` |
| [`recordById`](#interface-recordById) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:636-640` |
| [`recordOf`](#interface-recordOf) | function | ×0 | ×0 | The record of a started task. | `src/task/core-test-kit.ts:546-550` |
| [`registeredRepo`](#interface-registeredRepo) | function | ×0 | ×0 |  | `src/task/core-test-kit.ts:624-628` |
| [`restingTask`](#interface-restingTask) | function | ×0 | ×0 | Starts a task and waits for its runner to leave it `blocked`. | `src/task/core-test-kit.ts:557-562` |
| [`reviewGate`](#interface-reviewGate) | constant | ×0 | ×0 | The fake orchestrator's marker file: each turn holds until it exists (`FAKE_REVIEW_GATE`). | `src/task/core-test-kit.ts:648` |
| [`runnerEnded`](#interface-runnerEnded) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:543` |
| [`runnerHolding`](#interface-runnerHolding) | function | ×0 | ×0 | Starts a runner stand-in with `id` among its arguments and hands it the `lock`, as a poke or `sendCommand` does:… | `src/task/core-test-kit.ts:536-541` |
| [`scratch`](#interface-scratch) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:392` |
| [`spec`](#interface-spec) | constant | ×0 | ×0 | A wave task as `waves.start` and `waves.add` take it. | `src/task/core-test-kit.ts:619` |
| [`startPlanStore`](#interface-startPlanStore) | function | ×0 | ×0 | A plan store of `repo` (its own brainstorm) as the approval creates it, without its plan record. | `src/task/core-test-kit.ts:653-655` |
| [`startTask`](#interface-startTask) | function | ×0 | ×0 |  | `src/task/core-test-kit.ts:552-554` |
| [`startWave`](#interface-startWave) | function | ×0 | ×0 |  | `src/task/core-test-kit.ts:630-633` |
| [`stateOf`](#interface-stateOf) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:524` |
| [`taskEntry`](#interface-taskEntry) | constant | ×0 | ×0 | A wave task as a `tasks` event stores it: `spec` with its task id. | `src/task/core-test-kit.ts:621` |
| [`taskId`](#interface-taskId) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:616` |
| [`taskOf`](#interface-taskOf) | constant | ×0 | ×0 |  | `src/task/core-test-kit.ts:641-645` |
| [`testPath`](#interface-testPath) | constant | ×0 | ×0 | A PATH with the fake `pi` and without any directory that holds `agent-worktree`. | `src/task/core-test-kit.ts:394` |
| [`useCoreFixture`](#interface-useCoreFixture) | function | ×0 | ×0 | Sets up the test file's fixture and registers its hooks; call once at the top of the file. | `src/task/core-test-kit.ts:414-442` |
| [`waveId`](#interface-waveId) | constant | ×0 | ×0 | The running test's wave id of series `series` (1-9), number `n`; its task ids `taskId(n)`. | `src/task/core-test-kit.ts:615` |
| [`writeSession`](#interface-writeSession) | function | ×0 | ×0 |  | `src/task/core-test-kit.ts:607-612` |

<a id="interface-git"></a>

**`git`** · `src/task/core-test-kit.ts:489-491` · function · ×2 files · ×19 uses

```ts
export function git(cwd: string, ...args: string[]): string
```

<a id="interface-removeHome"></a>

**`removeHome`** · `src/task/core-test-kit.ts:456-481` · function · ×2 files · ×2 uses

```ts
export function removeHome(home: string): void
```

Stops every process whose command line holds `home` (a unique temporary directory), then removes it.

<a id="interface-stopPiSlotHosts"></a>

**`stopPiSlotHosts`** · `src/task/core-test-kit.ts:445-453` · function · ×2 files · ×2 uses

```ts
export async function stopPiSlotHosts(): Promise<void>
```

Stops the host of every pi-slot of the test's home: a host keeps the environment of the case that started it.

<a id="interface-GIT_ENV"></a>

**`GIT_ENV`** · `src/task/core-test-kit.ts:383-390` · constant · ×1 files · ×1 uses

```ts
export const GIT_ENV
```

The git identity and config every fixture runs git with.

<a id="interface-TASK_ENTRY"></a>

**`TASK_ENTRY`** · `src/task/core-test-kit.ts:605` · constant · ×1 files · ×2 uses

```ts
export const TASK_ENTRY
```

<a id="interface-caseDigits"></a>

**`caseDigits`** · `src/task/core-test-kit.ts:366` · constant · ×1 files · ×2 uses

```ts
export const caseDigits
```

`n` as the last group of an id: 12 digits.

<a id="interface-caseSerial"></a>

**`caseSerial`** · `src/task/core-test-kit.ts:363` · constant · ×1 files · ×5 uses

```ts
export const caseSerial
```

The running test's serial, 1 and up; 0 outside a `caseTests` body.

<a id="interface-caseTests"></a>

**`caseTests`** · `src/task/core-test-kit.ts:369-380` · function · ×1 files · ×2 uses

```ts
export function caseTests(setup?: () => void | Promise<void>): (name: string, body: () => unknown, timeoutMs?: number) => void
```

A `test` whose body (after `setup`, when given) runs in a scope of its own.

<a id="interface-restoreEnv"></a>

**`restoreEnv`** · `src/task/core-test-kit.ts:484-487` · function · ×1 files · ×1 uses

```ts
export function restoreEnv(saved: NodeJS.ProcessEnv): void
```

Sets the environment back to `saved`: a variable set since is removed.

<a id="interface-until"></a>

**`until`** · `src/task/core-test-kit.ts:516-522` · function · ×1 files · ×1 uses

```ts
export async function until(check: () => boolean | Promise<boolean>, timeoutMs = 30_000): Promise<void>
```

<a id="interface-writeFakePi"></a>

**`writeFakePi`** · `src/task/core-test-kit.ts:340-344` · function · ×1 files · ×1 uses

```ts
export function writeFakePi(bin: string): void
```

Writes the fake `pi` into `bin` (put it first on PATH).

<a id="interface-ID_1"></a>

**`ID_1`** · `src/task/core-test-kit.ts:580` · constant · ×0 files · ×0 uses

```ts
export const ID_1
```

<a id="interface-ID_2"></a>

**`ID_2`** · `src/task/core-test-kit.ts:581` · constant · ×0 files · ×0 uses

```ts
export const ID_2
```

<a id="interface-ID_3"></a>

**`ID_3`** · `src/task/core-test-kit.ts:582` · constant · ×0 files · ×0 uses

```ts
export const ID_3
```

<a id="interface-Listing"></a>

**`Listing`** · `src/task/core-test-kit.ts:650` · type · ×0 files · ×0 uses

```ts
export type Listing
```

<a id="interface-RUN"></a>

**`RUN`** · `src/task/core-test-kit.ts:579` · constant · ×0 files · ×0 uses

```ts
export const RUN
```

Part of every fixed id and session id here: a concurrent test run (another worktree) never matches these runners.

<a id="interface-SeededSpecification"></a>

**`SeededSpecification`** · `src/task/core-test-kit.ts:658` · type · ×0 files · ×0 uses

```ts
export type SeededSpecification
```

The fields of a seeded specification record; the record's defaults for the others (`repo` "": the brainstorm's own).

<a id="interface-TAG"></a>

**`TAG`** · `src/task/core-test-kit.ts:622` · constant · ×0 files · ×0 uses

```ts
export const TAG
```

<a id="interface-TASK_AGENTS"></a>

**`TASK_AGENTS`** · `src/task/core-test-kit.ts:603` · constant · ×0 files · ×0 uses

```ts
export const TASK_AGENTS: TaskAgents
```

The launches of a test task's agents.

<a id="interface-approvedPlanStore"></a>

**`approvedPlanStore`** · `src/task/core-test-kit.ts:665-674` · function · ×0 files · ×0 uses

```ts
export async function approvedPlanStore(repo: string, specifications: SeededSpecification[] = []): Promise<{ plan: PlanState; planId: string; specificationIds: string[] }>
```

A plan store of `repo` with its plan record and `specifications` in `repo`'s brainstorm, as the approval leaves them;
`specificationIds` in the order given. Without specifications the record is unapproved: the approval refuses an
approved plan without any, and a final wave runs the approval (`landFinishedPlan`), which would note that refusal.

<a id="interface-assignAgentValues"></a>

**`assignAgentValues`** · `src/task/core-test-kit.ts:399-411` · function · ×0 files · ×0 uses

```ts
export function assignAgentValues(values: Record<string, string>): () => void
```

Gives a pi extension in this process `values` as its agent values (an assignment file); returns the undo.

<a id="interface-caseDir"></a>

**`caseDir`** · `src/task/core-test-kit.ts:395` · constant · ×0 files · ×0 uses

```ts
export let caseDir: string
```

<a id="interface-commitSettings"></a>

**`commitSettings`** · `src/task/core-test-kit.ts:506-514` · function · ×0 files · ×0 uses

```ts
export function commitSettings(repo: string, settings: StoredSettings): void
```

Commits `settings` as the whole `settings` section of `factory.yaml` on `repo`'s checked-out `main`, where the factory reads it.

<a id="interface-expectError"></a>

**`expectError`** · `src/task/core-test-kit.ts:574-576` · function · ×0 files · ×0 uses

```ts
export async function expectError(promise: Promise<unknown>, code: FactoryError["code"]): Promise<void>
```

<a id="interface-failure"></a>

**`failure`** · `src/task/core-test-kit.ts:565-572` · function · ×0 files · ×0 uses

```ts
export async function failure(promise: Promise<unknown>): Promise<FactoryError>
```

The `FactoryError` `promise` rejects with.

<a id="interface-fakeRecord"></a>

**`fakeRecord`** · `src/task/core-test-kit.ts:584-599` · function · ×0 files · ×0 uses

```ts
export function fakeRecord(id: string, repo: string): TaskRecord
```

<a id="interface-getWave"></a>

**`getWave`** · `src/task/core-test-kit.ts:635` · constant · ×0 files · ×0 uses

```ts
export const getWave
```

<a id="interface-makeRepo"></a>

**`makeRepo`** · `src/task/core-test-kit.ts:494-503` · function · ×0 files · ×0 uses

```ts
export function makeRepo(withConfig = true, name = "repo"): string
```

A repo on `main` with one commit, `factory.yaml` in it unless `withConfig` is false.

<a id="interface-noted"></a>

**`noted`** · `src/task/core-test-kit.ts:347-354` · function · ×0 files · ×0 uses

```ts
export function noted<T = unknown>(kind: string): T[]
```

What the fake `pi`s of this test noted of `kind`, oldest first.

<a id="interface-prompts"></a>

**`prompts`** · `src/task/core-test-kit.ts:357` · constant · ×0 files · ×0 uses

```ts
export const prompts
```

The prompts the task's Pis got, oldest first.

<a id="interface-recordById"></a>

**`recordById`** · `src/task/core-test-kit.ts:636-640` · constant · ×0 files · ×0 uses

```ts
export const recordById
```

<a id="interface-recordOf"></a>

**`recordOf`** · `src/task/core-test-kit.ts:546-550` · function · ×0 files · ×0 uses

```ts
export async function recordOf(view: TaskView): Promise<TaskRecord>
```

The record of a started task.

<a id="interface-registeredRepo"></a>

**`registeredRepo`** · `src/task/core-test-kit.ts:624-628` · function · ×0 files · ×0 uses

```ts
export async function registeredRepo(withConfig = true): Promise<string>
```

<a id="interface-restingTask"></a>

**`restingTask`** · `src/task/core-test-kit.ts:557-562` · function · ×0 files · ×0 uses

```ts
export async function restingTask(repo: string): Promise<TaskRecord>
```

Starts a task and waits for its runner to leave it `blocked`.

<a id="interface-reviewGate"></a>

**`reviewGate`** · `src/task/core-test-kit.ts:648` · constant · ×0 files · ×0 uses

```ts
export const reviewGate
```

The fake orchestrator's marker file: each turn holds until it exists (`FAKE_REVIEW_GATE`).

<a id="interface-runnerEnded"></a>

**`runnerEnded`** · `src/task/core-test-kit.ts:543` · constant · ×0 files · ×0 uses

```ts
export const runnerEnded
```

<a id="interface-runnerHolding"></a>

**`runnerHolding`** · `src/task/core-test-kit.ts:536-541` · function · ×0 files · ×0 uses

```ts
export async function runnerHolding(lock: string, id: string, env: Record<string, string | undefined>): Promise<Bun.Subprocess>
```

Starts a runner stand-in with `id` among its arguments and hands it the `lock`, as a poke or `sendCommand` does:
`liveWaveRunners` or `liveRunners` finds it. It ends once `$FAKE_RUNNER_END` exists, sending nothing.

<a id="interface-scratch"></a>

**`scratch`** · `src/task/core-test-kit.ts:392` · constant · ×0 files · ×0 uses

```ts
export let scratch: string
```

<a id="interface-spec"></a>

**`spec`** · `src/task/core-test-kit.ts:619` · constant · ×0 files · ×0 uses

```ts
export const spec
```

A wave task as `waves.start` and `waves.add` take it.

<a id="interface-startPlanStore"></a>

**`startPlanStore`** · `src/task/core-test-kit.ts:653-655` · function · ×0 files · ×0 uses

```ts
export async function startPlanStore(repo: string): Promise<PlanState>
```

A plan store of `repo` (its own brainstorm) as the approval creates it, without its plan record.

<a id="interface-startTask"></a>

**`startTask`** · `src/task/core-test-kit.ts:552-554` · function · ×0 files · ×0 uses

```ts
export async function startTask(repo: string, title = "feat: add b"): Promise<TaskRecord>
```

<a id="interface-startWave"></a>

**`startWave`** · `src/task/core-test-kit.ts:630-633` · function · ×0 files · ×0 uses

```ts
export async function startWave(repo: string, tasks: unknown, extra: Record<string, unknown> = {}): Promise<WaveView>
```

<a id="interface-stateOf"></a>

**`stateOf`** · `src/task/core-test-kit.ts:524` · constant · ×0 files · ×0 uses

```ts
export const stateOf
```

<a id="interface-taskEntry"></a>

**`taskEntry`** · `src/task/core-test-kit.ts:621` · constant · ×0 files · ×0 uses

```ts
export const taskEntry
```

A wave task as a `tasks` event stores it: `spec` with its task id.

<a id="interface-taskId"></a>

**`taskId`** · `src/task/core-test-kit.ts:616` · constant · ×0 files · ×0 uses

```ts
export const taskId
```

<a id="interface-taskOf"></a>

**`taskOf`** · `src/task/core-test-kit.ts:641-645` · constant · ×0 files · ×0 uses

```ts
export const taskOf
```

<a id="interface-testPath"></a>

**`testPath`** · `src/task/core-test-kit.ts:394` · constant · ×0 files · ×0 uses

```ts
export let testPath: string
```

A PATH with the fake `pi` and without any directory that holds `agent-worktree`.

<a id="interface-useCoreFixture"></a>

**`useCoreFixture`** · `src/task/core-test-kit.ts:414-442` · function · ×0 files · ×0 uses

```ts
export function useCoreFixture(): void
```

Sets up the test file's fixture and registers its hooks; call once at the top of the file.

<a id="interface-waveId"></a>

**`waveId`** · `src/task/core-test-kit.ts:615` · constant · ×0 files · ×0 uses

```ts
export const waveId
```

The running test's wave id of series `series` (1-9), number `n`; its task ids `taskId(n)`.

<a id="interface-writeSession"></a>

**`writeSession`** · `src/task/core-test-kit.ts:607-612` · function · ×0 files · ×0 uses

```ts
export function writeSession(record: TaskRecord, entries: object[]): string
```
