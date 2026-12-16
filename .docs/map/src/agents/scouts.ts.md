# `src/agents/scouts.ts`

Scout domain: declaration/state log, detached job, view, cancel, join-by-concern, send with folder snapshot.

A scout is a dir `<factory home>/scouts/<callerKey>/<id>/` with scout.jsonl (memory-store Log: declaration + state, edits based on the item just read, final states never edited), written.jsonl (map entries written), lock/runner.log (detached job, base/job.ts), prompt.md, session/, report.md. sendScout: joins a queued/running scout of the same map store and concern (case/space-insensitive) whatever its plan; else resolves the model (DECISION GATE: tier from supervisor via scoutTier, else the wave overrides'/repo's `scout` role tier), stamps HEAD of dir, snapshots the whole folder as a commit under refs/factory/scouts/<id> (uncommitted files included), and starts the runner; a failed start deletes the ref. scoutView adds usage from the session found through the caller's agent records. SCOUT_LIMIT 4 per caller; waitForScout 15 min max.

Consumes:
- repoStoreName from repo-map
- memory-store Log/record
- startJob, readJob, stopJob, JobKind from src/base/job.ts
- latestSessionFile, readAgentRecords, callerKey from src/agents/agent-runs.ts
- sessionUsage from src/agents/metrics.ts
- snapshotCommit, git from src/base/git.ts
- loadSettings, resolveSettings, roleTier from src/base/settings.ts
- ROLES from src/agents/agent-roles.ts
- answers.ts types

Provides:
- sendScout, startScout, scoutView, scoutDirOf, waitForScout, cancelScout(s), planScouts, scoutTier, readScout, recordScoutState, writtenLog, runningScouts
- SCOUT_LIMIT, SCOUT_LENGTHS, ScoutLength, SUPERVISOR_SCOUT_TIERS, SCOUT_*_ENV names, scoutSnapshotRef, ScoutDeclaration, ScoutView

Invariants:
- Only the supervisor (a session caller) may pick a scout tier (mini|small); a factory agent's scout is refused one
- SCOUT_MAP_STORE_ENV = ROLES.scout.planValue
- Imports only Bun, node: and plain plugin modules
- The declaration stores no wave: the runner reads a task caller's wave from its task record

Facts:
- The scout's lock is taken before its declaration exists, so a scout without a live holder is not starting

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](agent-runs.ts.md)
- [`src/agents/metrics.ts`](metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/actions-scouts.ts`](../actions/actions-scouts.ts.md)
- [`src/agents/prompts.ts`](prompts.ts.md)
- [`src/agents/scout-runner.ts`](scout-runner.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/pi/map-tools.ts`](../pi/map-tools.ts.md)
- [`src/pi/scout-map-write.ts`](../pi/scout-map-write.ts.md)
- [`src/pi/scout-tool.ts`](../pi/scout-tool.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/role-figures.ts`](../wave/role-figures.ts.md)
- [`src/wave/scout-caller.ts`](../wave/scout-caller.ts.md)
- [`src/wave/wave-cancel.ts`](../wave/wave-cancel.ts.md)
- [`src/wave/wave-kept.ts`](../wave/wave-kept.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ScoutView`](#interface-ScoutView) | interface | ×7 | ×18 | A scout as clients see it. `running`: its runner lives. `interrupted`: not final, its runner gone. | `src/agents/scouts.ts:84-99` |
| [`SCOUT_COMMIT_ENV`](#interface-SCOUT_COMMIT_ENV) | constant | ×3 | ×3 |  | `src/agents/scouts.ts:49` |
| [`SCOUT_DIR_ENV`](#interface-SCOUT_DIR_ENV) | constant | ×3 | ×3 | The scout child's environment: its directory, its map's store and the commit it stamps facts with. | `src/agents/scouts.ts:47` |
| [`SCOUT_ID_ENV`](#interface-SCOUT_ID_ENV) | constant | ×3 | ×4 | Set on a scout's runner and child: a scout starts no scout. | `src/agents/scouts.ts:45` |
| [`SCOUT_MAP_STORE_ENV`](#interface-SCOUT_MAP_STORE_ENV) | constant | ×3 | ×3 |  | `src/agents/scouts.ts:48` |
| [`cancelScouts`](#interface-cancelScouts) | function | ×3 | ×4 | Cancels every scout of `caller` that has not ended (a cancelled task or wave). | `src/agents/scouts.ts:318-320` |
| [`scoutView`](#interface-scoutView) | function | ×3 | ×4 | The scout's view; `usage.cost` in dollars, unrounded. | `src/agents/scouts.ts:276-297` |
| [`readScout`](#interface-readScout) | function | ×2 | ×4 |  | `src/agents/scouts.ts:231-235` |
| [`realPath`](#interface-realPath) | function | ×2 | ×2 | `path` with its symlinks resolved; as given (absolute) when it does not exist. | `src/agents/scouts.ts:357-363` |
| [`recordScoutState`](#interface-recordScoutState) | function | ×2 | ×7 | Sets the scout's state unless it is final already; a stale read is read again. | `src/agents/scouts.ts:198-218` |
| [`scoutDirs`](#interface-scoutDirs) | function | ×2 | ×2 |  | `src/agents/scouts.ts:118-125` |
| [`scoutsDir`](#interface-scoutsDir) | function | ×2 | ×2 |  | `src/agents/scouts.ts:101-103` |
| [`writtenLog`](#interface-writtenLog) | function | ×2 | ×3 | The log of the scout's map writes, one item per accepted overview or note and per confirmed note path. | `src/agents/scouts.ts:254-256` |
| [`PlanScout`](#interface-PlanScout) | type | ×1 | ×1 | A scout started for a plan, whoever started it. | `src/agents/scouts.ts:335` |
| [`SCOUT_LENGTHS`](#interface-SCOUT_LENGTHS) | constant | ×1 | ×1 | How long a scout's report may be; each has its budget text (`SCOUT_REPORT_BUDGETS`). | `src/agents/scouts.ts:58` |
| [`SCOUT_LIMIT`](#interface-SCOUT_LIMIT) | constant | ×1 | ×1 |  | `src/agents/scouts.ts:34` |
| [`SUPERVISOR_SCOUT_TIERS`](#interface-SUPERVISOR_SCOUT_TIERS) | constant | ×1 | ×1 | The tiers the supervisor may pick for its scouts. | `src/agents/scouts.ts:366` |
| [`ScoutDeclaration`](#interface-ScoutDeclaration) | interface | ×1 | ×3 |  | `src/agents/scouts.ts:61-81` |
| [`ScoutLength`](#interface-ScoutLength) | type | ×1 | ×1 |  | `src/agents/scouts.ts:59` |
| [`directoryPath`](#interface-directoryPath) | function | ×1 | ×2 | `path` as repo-map's DirectoryPath: no leading `./`, no trailing `/`; `.` is the root (""). | `src/agents/scouts.ts:37-40` |
| [`planScouts`](#interface-planScouts) | function | ×1 | ×1 | Every scout of `plan` (its store), oldest first. | `src/agents/scouts.ts:338-350` |
| [`runningScouts`](#interface-runningScouts) | function | ×1 | ×1 | How many of `caller`'s scouts run now: state `running` with a live runner. | `src/agents/scouts.ts:300-307` |
| [`scoutDir`](#interface-scoutDir) | function | ×1 | ×1 |  | `src/agents/scouts.ts:105-107` |
| [`scoutDirOf`](#interface-scoutDirOf) | function | ×1 | ×1 | The folder of the scout whose id is `id` or starts with it. | `src/agents/scouts.ts:454-456` |
| [`scoutJob`](#interface-scoutJob) | constant | ×1 | ×1 | Scouts as detached jobs: the id is the scout's directory; the job ends with a final scout state. | `src/agents/scouts.ts:238-246` |
| [`scoutSnapshotRef`](#interface-scoutSnapshotRef) | function | ×1 | ×2 | The ref that keeps a scout's snapshot of its caller's folder alive while the scout runs. | `src/agents/scouts.ts:52-54` |
| [`scoutTier`](#interface-scoutTier) | function | ×1 | ×1 | The tier `tier` a scout of a `caller` runs on; undefined: the `scout` role's. | `src/agents/scouts.ts:370-375` |
| [`sendScout`](#interface-sendScout) | function | ×1 | ×1 | The scout for `request`: the one of its repository's map working on the concern (joined), else a new one. `dir`: the… | `src/agents/scouts.ts:428-451` |
| [`waitForScout`](#interface-waitForScout) | function | ×1 | ×1 | Waits until the scout in `dir` ended or was interrupted, 15 minutes at the latest. | `src/agents/scouts.ts:385-393` |
| [`writeScoutDeclaration`](#interface-writeScoutDeclaration) | function | ×1 | ×1 |  | `src/agents/scouts.ts:170-177` |
| [`SCOUT_RUNNER_PATH`](#interface-SCOUT_RUNNER_PATH) | constant | ×0 | ×0 | `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory. | `src/agents/scouts.ts:43` |
| [`ScoutFold`](#interface-ScoutFold) | interface | ×0 | ×0 |  | `src/agents/scouts.ts:220-227` |
| [`ScoutRequest`](#interface-ScoutRequest) | type | ×0 | ×0 | `repo`: the primary checkout of `dir`. `waveOverrides`: the settings of the wave whose models it runs on, null: the… | `src/agents/scouts.ts:414-425` |
| [`cancelScout`](#interface-cancelScout) | function | ×0 | ×0 | Cancels the scout in `dir` unless it ended: state `cancelled`, then its runner (and the child) stopped. | `src/agents/scouts.ts:310-315` |
| [`scoutLockPath`](#interface-scoutLockPath) | function | ×0 | ×0 | The scout runner's pid lock. | `src/agents/scouts.ts:110-112` |
| [`scoutLog`](#interface-scoutLog) | function | ×0 | ×0 |  | `src/agents/scouts.ts:155-157` |
| [`scoutSessionPath`](#interface-scoutSessionPath) | function | ×0 | ×0 | The file of the scout's latest session, from its caller's agent records; null before it started one. | `src/agents/scouts.ts:265-267` |
| [`startScout`](#interface-startScout) | function | ×0 | ×0 | Writes the scout's record (`queued`) under its lock and starts its runner; a runner that does not start records… | `src/agents/scouts.ts:323-332` |

<a id="interface-ScoutView"></a>

**`ScoutView`** · `src/agents/scouts.ts:84-99` · interface · ×7 files · ×18 uses

```ts
export interface ScoutView extends Omit<ScoutDeclaration, "cwd">
```

A scout as clients see it. `running`: its runner lives. `interrupted`: not final, its runner gone.

<a id="interface-SCOUT_COMMIT_ENV"></a>

**`SCOUT_COMMIT_ENV`** · `src/agents/scouts.ts:49` · constant · ×3 files · ×3 uses

```ts
export const SCOUT_COMMIT_ENV
```

<a id="interface-SCOUT_DIR_ENV"></a>

**`SCOUT_DIR_ENV`** · `src/agents/scouts.ts:47` · constant · ×3 files · ×3 uses

```ts
export const SCOUT_DIR_ENV
```

The scout child's environment: its directory, its map's store and the commit it stamps facts with.

<a id="interface-SCOUT_ID_ENV"></a>

**`SCOUT_ID_ENV`** · `src/agents/scouts.ts:45` · constant · ×3 files · ×4 uses

```ts
export const SCOUT_ID_ENV
```

Set on a scout's runner and child: a scout starts no scout.

<a id="interface-SCOUT_MAP_STORE_ENV"></a>

**`SCOUT_MAP_STORE_ENV`** · `src/agents/scouts.ts:48` · constant · ×3 files · ×3 uses

```ts
export const SCOUT_MAP_STORE_ENV
```

<a id="interface-cancelScouts"></a>

**`cancelScouts`** · `src/agents/scouts.ts:318-320` · function · ×3 files · ×4 uses

```ts
export async function cancelScouts(caller: AgentCaller): Promise<void>
```

Cancels every scout of `caller` that has not ended (a cancelled task or wave).

<a id="interface-scoutView"></a>

**`scoutView`** · `src/agents/scouts.ts:276-297` · function · ×3 files · ×4 uses

```ts
export async function scoutView(dir: string): Promise<ScoutView>
```

The scout's view; `usage.cost` in dollars, unrounded.

<a id="interface-readScout"></a>

**`readScout`** · `src/agents/scouts.ts:231-235` · function · ×2 files · ×4 uses

```ts
export async function readScout(dir: string): Promise<Scout>
```

<a id="interface-realPath"></a>

**`realPath`** · `src/agents/scouts.ts:357-363` · function · ×2 files · ×2 uses

```ts
export function realPath(path: string): string
```

`path` with its symlinks resolved; as given (absolute) when it does not exist.

<a id="interface-recordScoutState"></a>

**`recordScoutState`** · `src/agents/scouts.ts:198-218` · function · ×2 files · ×7 uses

```ts
export async function recordScoutState(dir: string, state: ScoutState, error?: string): Promise<void>
```

Sets the scout's state unless it is final already; a stale read is read again.

<a id="interface-scoutDirs"></a>

**`scoutDirs`** · `src/agents/scouts.ts:118-125` · function · ×2 files · ×2 uses

```ts
export async function scoutDirs(caller?: AgentCaller): Promise<string[]>
```

<a id="interface-scoutsDir"></a>

**`scoutsDir`** · `src/agents/scouts.ts:101-103` · function · ×2 files · ×2 uses

```ts
export function scoutsDir(): string
```

<a id="interface-writtenLog"></a>

**`writtenLog`** · `src/agents/scouts.ts:254-256` · function · ×2 files · ×3 uses

```ts
export function writtenLog(dir: string): Log<typeof written.fields>
```

The log of the scout's map writes, one item per accepted overview or note and per confirmed note path.

<a id="interface-PlanScout"></a>

**`PlanScout`** · `src/agents/scouts.ts:335` · type · ×1 files · ×1 uses

```ts
export type PlanScout
```

A scout started for a plan, whoever started it.

<a id="interface-SCOUT_LENGTHS"></a>

**`SCOUT_LENGTHS`** · `src/agents/scouts.ts:58` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_LENGTHS
```

How long a scout's report may be; each has its budget text (`SCOUT_REPORT_BUDGETS`).

<a id="interface-SCOUT_LIMIT"></a>

**`SCOUT_LIMIT`** · `src/agents/scouts.ts:34` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_LIMIT
```

<a id="interface-SUPERVISOR_SCOUT_TIERS"></a>

**`SUPERVISOR_SCOUT_TIERS`** · `src/agents/scouts.ts:366` · constant · ×1 files · ×1 uses

```ts
export const SUPERVISOR_SCOUT_TIERS
```

The tiers the supervisor may pick for its scouts.

<a id="interface-ScoutDeclaration"></a>

**`ScoutDeclaration`** · `src/agents/scouts.ts:61-81` · interface · ×1 files · ×3 uses

```ts
export interface ScoutDeclaration
```

<a id="interface-ScoutLength"></a>

**`ScoutLength`** · `src/agents/scouts.ts:59` · type · ×1 files · ×1 uses

```ts
export type ScoutLength
```

<a id="interface-directoryPath"></a>

**`directoryPath`** · `src/agents/scouts.ts:37-40` · function · ×1 files · ×2 uses

```ts
export function directoryPath(path: string): string
```

`path` as repo-map's DirectoryPath: no leading `./`, no trailing `/`; `.` is the root ("").

<a id="interface-planScouts"></a>

**`planScouts`** · `src/agents/scouts.ts:338-350` · function · ×1 files · ×1 uses

```ts
export async function planScouts(plan: string): Promise<PlanScout[]>
```

Every scout of `plan` (its store), oldest first.

<a id="interface-runningScouts"></a>

**`runningScouts`** · `src/agents/scouts.ts:300-307` · function · ×1 files · ×1 uses

```ts
export async function runningScouts(caller: AgentCaller): Promise<number>
```

How many of `caller`'s scouts run now: state `running` with a live runner.

<a id="interface-scoutDir"></a>

**`scoutDir`** · `src/agents/scouts.ts:105-107` · function · ×1 files · ×1 uses

```ts
export function scoutDir(caller: AgentCaller, id: string): string
```

<a id="interface-scoutDirOf"></a>

**`scoutDirOf`** · `src/agents/scouts.ts:454-456` · function · ×1 files · ×1 uses

```ts
export async function scoutDirOf(id: string): Promise<string>
```

The folder of the scout whose id is `id` or starts with it.

<a id="interface-scoutJob"></a>

**`scoutJob`** · `src/agents/scouts.ts:238-246` · constant · ×1 files · ×1 uses

```ts
export const scoutJob: JobKind<Scout>
```

Scouts as detached jobs: the id is the scout's directory; the job ends with a final scout state.

<a id="interface-scoutSnapshotRef"></a>

**`scoutSnapshotRef`** · `src/agents/scouts.ts:52-54` · function · ×1 files · ×2 uses

```ts
export function scoutSnapshotRef(id: string): string
```

The ref that keeps a scout's snapshot of its caller's folder alive while the scout runs.

<a id="interface-scoutTier"></a>

**`scoutTier`** · `src/agents/scouts.ts:370-375` · function · ×1 files · ×1 uses

```ts
export function scoutTier(caller: AgentCaller["kind"], tier: unknown): Tier | undefined
```

The tier `tier` a scout of a `caller` runs on; undefined: the `scout` role's.

<a id="interface-sendScout"></a>

**`sendScout`** · `src/agents/scouts.ts:428-451` · function · ×1 files · ×1 uses

```ts
export async function sendScout(request: ScoutRequest, env?: RunnerEnv): Promise<{ dir: string; joined: boolean }>
```

The scout for `request`: the one of its repository's map working on the concern (joined), else a new one. `dir`: the scout's directory.

<a id="interface-waitForScout"></a>

**`waitForScout`** · `src/agents/scouts.ts:385-393` · function · ×1 files · ×1 uses

```ts
export async function waitForScout(dir: string, signal?: AbortSignal): Promise<{ scout: ScoutView; timedOut: boolean }>
```

Waits until the scout in `dir` ended or was interrupted, 15 minutes at the latest.

<a id="interface-writeScoutDeclaration"></a>

**`writeScoutDeclaration`** · `src/agents/scouts.ts:170-177` · function · ×1 files · ×1 uses

```ts
export async function writeScoutDeclaration(dir: string, declaration: ScoutDeclaration): Promise<void>
```

<a id="interface-SCOUT_RUNNER_PATH"></a>

**`SCOUT_RUNNER_PATH`** · `src/agents/scouts.ts:43` · constant · ×0 files · ×0 uses

```ts
export const SCOUT_RUNNER_PATH
```

`import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory.

<a id="interface-ScoutFold"></a>

**`ScoutFold`** · `src/agents/scouts.ts:220-227` · interface · ×0 files · ×0 uses

```ts
export interface ScoutFold
```

<a id="interface-ScoutRequest"></a>

**`ScoutRequest`** · `src/agents/scouts.ts:414-425` · type · ×0 files · ×0 uses

```ts
export type ScoutRequest
```

`repo`: the primary checkout of `dir`. `waveOverrides`: the settings of the wave whose models it runs on, null: the repository's.
`tier`: the supervisor's pick (`scoutTier`); absent: the `scout` role's. `writes`: directories, as given. `length`: default normal.

<a id="interface-cancelScout"></a>

**`cancelScout`** · `src/agents/scouts.ts:310-315` · function · ×0 files · ×0 uses

```ts
export async function cancelScout(dir: string): Promise<void>
```

Cancels the scout in `dir` unless it ended: state `cancelled`, then its runner (and the child) stopped.

<a id="interface-scoutLockPath"></a>

**`scoutLockPath`** · `src/agents/scouts.ts:110-112` · function · ×0 files · ×0 uses

```ts
export function scoutLockPath(dir: string): string
```

The scout runner's pid lock.

<a id="interface-scoutLog"></a>

**`scoutLog`** · `src/agents/scouts.ts:155-157` · function · ×0 files · ×0 uses

```ts
export function scoutLog(dir: string): Log<typeof scout.fields>
```

<a id="interface-scoutSessionPath"></a>

**`scoutSessionPath`** · `src/agents/scouts.ts:265-267` · function · ×0 files · ×0 uses

```ts
export async function scoutSessionPath(declaration: Pick<ScoutDeclaration, "id" | "caller">): Promise<string | null>
```

The file of the scout's latest session, from its caller's agent records; null before it started one.

<a id="interface-startScout"></a>

**`startScout`** · `src/agents/scouts.ts:323-332` · function · ×0 files · ×0 uses

```ts
export async function startScout(declaration: ScoutDeclaration, env: RunnerEnv = process.env): Promise<string>
```

Writes the scout's record (`queued`) under its lock and starts its runner; a runner that does not start records `failed`. Resolves with its directory.
