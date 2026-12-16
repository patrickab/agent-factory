# `src/wave/wave-test-kit.ts`

Shared test kit of wave tests: real git repos, waves with task records and sessions, fake pi, session writers.

`useWaveFixture()` (called once per test file) makes a scratch dir, a fresh case dir and env per test, stops every wave runner and task runner after each test, and removes the scratch dir after the file. Builders (`waveRepo`, `eachWave`) create a real repo on `main`, the wave branch with commits, task records and session files resting in a given state. Also helpers to write sessions by hand (`writeJsonl`, `sessionCall`, `endedScout`, `seedAgentRecord`) and read the wave back (`getWave`, `timeline`).

Consumes:
- task/core-test-kit (caseTests, git, writeFakePi, TASK_ENTRY, ...)
- wave-store, task records, agents/agent-runs recordAgentLaunch, agents/scouts, pool/pi-slots
- core.ts callAction

Provides:
- useWaveFixture, caseDir, waveRepo, eachWave, taskRecord, setState, commit, holding, expectLandedAsOne
- WAVE/TAG/BRANCH/RUN ids, read/folded/spec/states/declaration/stage fold helpers
- seedAgentRecord, seedOrchestratorRecord, writeJsonl, sessionCall, writeScoutSession, endedScout

Invariants:
- Ids embed a per-process random RUN so concurrent test runs never match each other's runners
- Session files use Pi's on-disk entry shapes so tests can sum usage themselves

Facts:
- Test kit: not checked by area-order; not production code

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/core.ts`](../core.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/orchestrator.ts`](orchestrator.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-review.ts`](wave-review.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`BRANCH`](#interface-BRANCH) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:65` |
| [`RUN`](#interface-RUN) | constant | ×0 | ×0 | Part of every fixed id and session id here: a concurrent test run (another worktree) never matches these runners. | `src/wave/wave-test-kit.ts:62` |
| [`TAG`](#interface-TAG) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:64` |
| [`WAVE`](#interface-WAVE) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:63` |
| [`branchFolder`](#interface-branchFolder) | function | ×0 | ×0 | A folder with the task's branch checked out, for a test that works on the branch by hand; remove it after. | `src/wave/wave-test-kit.ts:130-134` |
| [`caseDir`](#interface-caseDir) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:31` |
| [`commit`](#interface-commit) | function | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:54-59` |
| [`declaration`](#interface-declaration) | function | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:186-202` |
| [`eachWave`](#interface-eachWave) | function | ×0 | ×0 | A wave whose tasks `keys` each rest in `state` on a branch off the wave's branch with `&lt;key>.txt` committed, as… | `src/wave/wave-test-kit.ts:137-148` |
| [`endedScout`](#interface-endedScout) | function | ×0 | ×0 | A scout of `caller` that ran and ended done, its session holding `entries` and its launch recorded; answers its session… | `src/wave/wave-test-kit.ts:258-268` |
| [`expectLandedAsOne`](#interface-expectLandedAsOne) | function | ×0 | ×0 | Asserts the wave `WAVE()` landed on `main` as one commit on `below` (main's log under it, newest first): the wave's… | `src/wave/wave-test-kit.ts:122-127` |
| [`folded`](#interface-folded) | function | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:216-220` |
| [`getWave`](#interface-getWave) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:165` |
| [`holding`](#interface-holding) | function | ×0 | ×0 | Holds the runner's lock in this process while `act` runs: a poke leaves its marker and starts no runner. | `src/wave/wave-test-kit.ts:173-180` |
| [`read`](#interface-read) | function | ×0 | ×0 | The fold `readWave` answers for a new wave with `events` (its own home: the id's first 8 characters name it). | `src/wave/wave-test-kit.ts:209-214` |
| [`seedAgentRecord`](#interface-seedAgentRecord) | function | ×0 | ×0 | Records a launch of the agent `handle` in `session` as its launch does, for a session a test writes by hand: readers… | `src/wave/wave-test-kit.ts:225-227` |
| [`seedOrchestratorRecord`](#interface-seedOrchestratorRecord) | function | ×0 | ×0 | `seedAgentRecord` of the orchestrator of the wave `id`, its session in its home. | `src/wave/wave-test-kit.ts:230-233` |
| [`sessionCall`](#interface-sessionCall) | function | ×0 | ×0 | A model call of `cost` dollars as Pi writes it: an assistant message, or a `usage` entry of kind `cache_warm`. | `src/wave/wave-test-kit.ts:243-247` |
| [`sessionPath`](#interface-sessionPath) | constant | ×0 | ×0 | The session file of the wave's task `key`. | `src/wave/wave-test-kit.ts:151` |
| [`setState`](#interface-setState) | function | ×0 | ×0 | Appends a state to the session of the wave's task `key` (made with its header and task entry when missing). | `src/wave/wave-test-kit.ts:154-163` |
| [`spec`](#interface-spec) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:204` |
| [`stage`](#interface-stage) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:222` |
| [`states`](#interface-states) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:205` |
| [`taskId`](#interface-taskId) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:66` |
| [`taskRecord`](#interface-taskRecord) | function | ×0 | ×0 | The record of the wave's task `key`, the `n`th: its branch `task-&lt;key>` (not made). | `src/wave/wave-test-kit.ts:69-72` |
| [`timeline`](#interface-timeline) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:167` |
| [`useWaveFixture`](#interface-useWaveFixture) | function | ×0 | ×0 | Sets up the test file's fixture and registers its hooks; answers the file's `test`. | `src/wave/wave-test-kit.ts:35-52` |
| [`uuid`](#interface-uuid) | function | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:182-184` |
| [`waveHeldSlots`](#interface-waveHeldSlots) | constant | ×0 | ×0 | The dirs of the pi-slots a live process holds for the wave. | `src/wave/wave-test-kit.ts:169-170` |
| [`waveRepo`](#interface-waveRepo) | function | ×0 | ×0 | A wave whose tasks' runs are over: the wave's branch holds one commit per task (a adds b.txt, then b after a adds… | `src/wave/wave-test-kit.ts:105-116` |
| [`waves`](#interface-waves) | constant | ×0 | ×0 |  | `src/wave/wave-test-kit.ts:207` |
| [`writeJsonl`](#interface-writeJsonl) | function | ×0 | ×0 | Writes `entries` as a JSONL session file at `path`, its directory made; answers `path`. | `src/wave/wave-test-kit.ts:236-240` |
| [`writeScoutSession`](#interface-writeScoutSession) | function | ×0 | ×0 | The session file of the scout of `caller` in `dir`, one model call of `usage`, and its launch's agent record. | `src/wave/wave-test-kit.ts:250-255` |

<a id="interface-BRANCH"></a>

**`BRANCH`** · `src/wave/wave-test-kit.ts:65` · constant · ×0 files · ×0 uses

```ts
export const BRANCH
```

<a id="interface-RUN"></a>

**`RUN`** · `src/wave/wave-test-kit.ts:62` · constant · ×0 files · ×0 uses

```ts
export const RUN
```

Part of every fixed id and session id here: a concurrent test run (another worktree) never matches these runners.

<a id="interface-TAG"></a>

**`TAG`** · `src/wave/wave-test-kit.ts:64` · constant · ×0 files · ×0 uses

```ts
export const TAG
```

<a id="interface-WAVE"></a>

**`WAVE`** · `src/wave/wave-test-kit.ts:63` · constant · ×0 files · ×0 uses

```ts
export const WAVE
```

<a id="interface-branchFolder"></a>

**`branchFolder`** · `src/wave/wave-test-kit.ts:130-134` · function · ×0 files · ×0 uses

```ts
export function branchFolder(record: TaskRecord): string
```

A folder with the task's branch checked out, for a test that works on the branch by hand; remove it after.

<a id="interface-caseDir"></a>

**`caseDir`** · `src/wave/wave-test-kit.ts:31` · constant · ×0 files · ×0 uses

```ts
export let caseDir: string
```

<a id="interface-commit"></a>

**`commit`** · `src/wave/wave-test-kit.ts:54-59` · function · ×0 files · ×0 uses

```ts
export function commit(cwd: string, file: string, text: string, message: string): string
```

<a id="interface-declaration"></a>

**`declaration`** · `src/wave/wave-test-kit.ts:186-202` · function · ×0 files · ×0 uses

```ts
export function declaration(id: string, overrides: Partial<WaveDeclaration> = {}): WaveDeclaration
```

<a id="interface-eachWave"></a>

**`eachWave`** · `src/wave/wave-test-kit.ts:137-148` · function · ×0 files · ×0 uses

```ts
export async function eachWave(keys: string[], state = "reviewing", plan: string | null = null): Promise<string>
```

A wave whose tasks `keys` each rest in `state` on a branch off the wave's branch with `<key>.txt` committed, as commit-on-rest leaves it.

<a id="interface-endedScout"></a>

**`endedScout`** · `src/wave/wave-test-kit.ts:258-268` · function · ×0 files · ×0 uses

```ts
export async function endedScout(caller: AgentCaller, repo: string, plan: string | null, createdAt: string, entries: readonly object[]): Promise<string>
```

A scout of `caller` that ran and ended done, its session holding `entries` and its launch recorded; answers its session file.

<a id="interface-expectLandedAsOne"></a>

**`expectLandedAsOne`** · `src/wave/wave-test-kit.ts:122-127` · function · ×0 files · ×0 uses

```ts
export function expectLandedAsOne(repo: string, below: string, subjects = ["feat: add b", "feat: add c"]): void
```

Asserts the wave `WAVE()` landed on `main` as one commit on `below` (main's log under it, newest first): the
wave's title, the tree of its ref, `subjects` (oldest first) its task commits under the ref.

<a id="interface-folded"></a>

**`folded`** · `src/wave/wave-test-kit.ts:216-220` · function · ×0 files · ×0 uses

```ts
export function folded(tasks: ReturnType<typeof spec>[], started: string[] = []): Promise<WaveFold>
```

<a id="interface-getWave"></a>

**`getWave`** · `src/wave/wave-test-kit.ts:165` · constant · ×0 files · ×0 uses

```ts
export const getWave
```

<a id="interface-holding"></a>

**`holding`** · `src/wave/wave-test-kit.ts:173-180` · function · ×0 files · ×0 uses

```ts
export async function holding<T>(act: () => Promise<T>): Promise<T>
```

Holds the runner's lock in this process while `act` runs: a poke leaves its marker and starts no runner.

<a id="interface-read"></a>

**`read`** · `src/wave/wave-test-kit.ts:209-214` · function · ×0 files · ×0 uses

```ts
export async function read(events: WaveEvent[], overrides: Partial<WaveDeclaration> = {}): Promise<WaveFold>
```

The fold `readWave` answers for a new wave with `events` (its own home: the id's first 8 characters name it).

<a id="interface-seedAgentRecord"></a>

**`seedAgentRecord`** · `src/wave/wave-test-kit.ts:225-227` · function · ×0 files · ×0 uses

```ts
export async function seedAgentRecord(handle: string, role: AgentRole, caller: AgentCaller, session: AgentSession): Promise<void>
```

Records a launch of the agent `handle` in `session` as its launch does, for a session a test writes by hand: readers find sessions only through records.

<a id="interface-seedOrchestratorRecord"></a>

**`seedOrchestratorRecord`** · `src/wave/wave-test-kit.ts:230-233` · function · ×0 files · ×0 uses

```ts
export async function seedOrchestratorRecord(id: string): Promise<void>
```

`seedAgentRecord` of the orchestrator of the wave `id`, its session in its home.

<a id="interface-sessionCall"></a>

**`sessionCall`** · `src/wave/wave-test-kit.ts:243-247` · function · ×0 files · ×0 uses

```ts
export function sessionCall(timestamp: string, cost: number, kind: "message" | "cache_warm" = "message"): object
```

A model call of `cost` dollars as Pi writes it: an assistant message, or a `usage` entry of kind `cache_warm`.

<a id="interface-sessionPath"></a>

**`sessionPath`** · `src/wave/wave-test-kit.ts:151` · constant · ×0 files · ×0 uses

```ts
export const sessionPath
```

The session file of the wave's task `key`.

<a id="interface-setState"></a>

**`setState`** · `src/wave/wave-test-kit.ts:154-163` · function · ×0 files · ×0 uses

```ts
export function setState(key: string, state: string, round = 1): void
```

Appends a state to the session of the wave's task `key` (made with its header and task entry when missing).

<a id="interface-spec"></a>

**`spec`** · `src/wave/wave-test-kit.ts:204` · constant · ×0 files · ×0 uses

```ts
export const spec
```

<a id="interface-stage"></a>

**`stage`** · `src/wave/wave-test-kit.ts:222` · constant · ×0 files · ×0 uses

```ts
export const stage
```

<a id="interface-states"></a>

**`states`** · `src/wave/wave-test-kit.ts:205` · constant · ×0 files · ×0 uses

```ts
export const states
```

<a id="interface-taskId"></a>

**`taskId`** · `src/wave/wave-test-kit.ts:66` · constant · ×0 files · ×0 uses

```ts
export const taskId
```

<a id="interface-taskRecord"></a>

**`taskRecord`** · `src/wave/wave-test-kit.ts:69-72` · function · ×0 files · ×0 uses

```ts
export function taskRecord(repo: string, key: string, n: number): TaskRecord
```

The record of the wave's task `key`, the `n`th: its branch `task-<key>` (not made).

<a id="interface-timeline"></a>

**`timeline`** · `src/wave/wave-test-kit.ts:167` · constant · ×0 files · ×0 uses

```ts
export const timeline
```

<a id="interface-useWaveFixture"></a>

**`useWaveFixture`** · `src/wave/wave-test-kit.ts:35-52` · function · ×0 files · ×0 uses

```ts
export function useWaveFixture(): ReturnType<typeof caseTests>
```

Sets up the test file's fixture and registers its hooks; answers the file's `test`.

<a id="interface-uuid"></a>

**`uuid`** · `src/wave/wave-test-kit.ts:182-184` · function · ×0 files · ×0 uses

```ts
export function uuid(n: number): string
```

<a id="interface-waveHeldSlots"></a>

**`waveHeldSlots`** · `src/wave/wave-test-kit.ts:169-170` · constant · ×0 files · ×0 uses

```ts
export const waveHeldSlots
```

The dirs of the pi-slots a live process holds for the wave.

<a id="interface-waveRepo"></a>

**`waveRepo`** · `src/wave/wave-test-kit.ts:105-116` · function · ×0 files · ×0 uses

```ts
export async function waveRepo(config = 'gates:\n  - ["true"]\n', state = "done", overrides: Overrides = {}, plan: string | null = null, goal?: string): Promise<string>
```

A wave whose tasks' runs are over: the wave's branch holds one commit per task (a adds b.txt, then b after a adds
c.txt), the tasks' sessions rest in `state`; with `goal` it is orchestrated. Returns the repo.

<a id="interface-waves"></a>

**`waves`** · `src/wave/wave-test-kit.ts:207` · constant · ×0 files · ×0 uses

```ts
export let waves
```

<a id="interface-writeJsonl"></a>

**`writeJsonl`** · `src/wave/wave-test-kit.ts:236-240` · function · ×0 files · ×0 uses

```ts
export function writeJsonl(path: string, entries: readonly object[]): string
```

Writes `entries` as a JSONL session file at `path`, its directory made; answers `path`.

<a id="interface-writeScoutSession"></a>

**`writeScoutSession`** · `src/wave/wave-test-kit.ts:250-255` · function · ×0 files · ×0 uses

```ts
export async function writeScoutSession(dir: string, caller: AgentCaller, usage: Usage): Promise<void>
```

The session file of the scout of `caller` in `dir`, one model call of `usage`, and its launch's agent record.
