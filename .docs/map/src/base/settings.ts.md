# `src/base/settings.ts`

Per-repository settings table, tier/role model resolution over defaults.yaml, agent config and factory home paths.

Owns the one `SETTINGS` table (schema, default, scopes repo/task/wave), tolerant checking per scope, per-repo YAML files (`<factoryHome>/repos/<encoded path>.yaml`, which double as repository registration), and resolution of `models`/`roles` merged per name over `defaults.yaml`. Also resolves role tier/model (the DECISION GATEs), loads the agent configuration (`agents` key of defaults.yaml with `<factoryHome>/agents.yaml` replacing keys whole, including the machine's optional t3 `engine` and `harnesses`) and resolves factory extensions (missing one fails the launch).

Consumes:
- defaults.yaml at repo root
- <factoryHome>/agents.yaml, models/roles stored settings
- answers.ts tiers, roles, StoredSettings
- pi-schema
- util.ts

Provides:
- SETTINGS, settingsSchema, checkSettings, loadSettings, saveSettings, resolveSettings, registeredRepos, settingsPath
- roleTier, roleModel, coderModels, taskCoderTier, WAVE_TIERS, TASK_TIERS, MAX_ROUNDS_LIMIT
- agentConfig (optional engine {url, token, agents}, optional harnesses tier -> harness id), agentConfigPath, factoryExtensions, agentDir, factoryHome, repoDirName, loadDefaults, DEFAULTS_PATH
- threadHarness(tier): the configured harness of the tier, else "pi-bare"

Invariants:
- checkSettings drops keys outside the scope (another scope's, removed, `by`) before validating
- loadDefaults requires every tier and role named
- agentDir and agentConfig are read on every call so tests and changed files reach the next launch
- The shipped defaults must set every agent key but `engine` and `harnesses`, which are the machine's own; a malformed one fails naming the file and key
- engine.agents is optional and defaults to false; a non-boolean fails naming engine.agents
- harnesses keys must be tiers and values non-empty strings
- A coder task's tier must be one of roles.coder, default the last
- preview is stored for clients and never acted on

State:
- cachedDefaults: module-level cache of defaults.yaml models/roles

Facts:
- outputReportTokens (default 25000) and outputStopTokens (default 100000) are repo-scope only, int >= 0, 0 turns that output limit off

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/agents/tool-server.ts`](../agents/tool-server.ts.md)
- [`src/base/dependency-checkouts.ts`](dependency-checkouts.ts.md)
- [`src/base/engine.ts`](engine.ts.md)
- [`src/base/models.ts`](models.ts.md)
- [`src/base/run-facts.ts`](run-facts.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notified.ts`](../notify/notified.ts.md)
- [`src/pi/defaults-command.ts`](../pi/defaults-command.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-stage.ts`](../plan/plan-stage.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/pool/test-slots.ts`](../pool/test-slots.ts.md)
- [`src/release.ts`](../release.ts.md)
- [`src/scenarios/scenario-kit.ts`](../scenarios/scenario-kit.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-tasks.ts`](../wave/wave-tasks.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`factoryHome`](#interface-factoryHome) | function | ×24 | ×30 |  | `src/base/settings.ts:236-238` |
| [`resolveSettings`](#interface-resolveSettings) | function | ×10 | ×12 | Each key: the last layer that sets it, else the table's default. `models` and `roles` merge per name over… | `src/base/settings.ts:297-308` |
| [`loadSettings`](#interface-loadSettings) | function | ×9 | ×9 | A missing file is `{}`. An invalid file throws an `Error` naming the file and the wrong key. | `src/base/settings.ts:268-276` |
| [`roleTier`](#interface-roleTier) | function | ×5 | ×5 | The tier `role` runs on. `tier`: a task's `model`, one of `roles.coder` (refused otherwise), absent its last. | `src/base/settings.ts:312-318` |
| [`WAVE_TIERS`](#interface-WAVE_TIERS) | constant | ×4 | ×5 | The tiers a role and a wave's task may run on: mini serves only supervisor scouts and `tasks.start` tasks. | `src/base/settings.ts:26` |
| [`agentConfig`](#interface-agentConfig) | function | ×3 | ×4 | The shipped `agents` with each key the machine file sets replaced; `~/` expanded in every path. | `src/base/settings.ts:149-155` |
| [`settingsSchema`](#interface-settingsSchema) | function | ×3 | ×3 | The settings `scope` takes, each optional, no other key: an action's param and the check of a stored file. | `src/base/settings.ts:72-74` |
| [`agentConfigPath`](#interface-agentConfigPath) | function | ×2 | ×5 |  | `src/base/settings.ts:144-146` |
| [`factoryExtensions`](#interface-factoryExtensions) | function | ×2 | ×2 | Pi's `-e` sources of every factory pi in load order: the factory entry, then the configured extensions, an `npm:` one… | `src/base/settings.ts:223-225` |
| [`registeredRepos`](#interface-registeredRepos) | function | ×2 | ×5 | The repositories that have a settings file, sorted. | `src/base/settings.ts:260-265` |
| [`releasesDir`](#interface-releasesDir) | function | ×2 | ×15 | The factory's releases (`src/release.ts`): its link `current` names the commit every runner and Pi's plugin run. | `src/base/settings.ts:241-243` |
| [`repoDirName`](#interface-repoDirName) | function | ×2 | ×2 | Pi's directory name of a path (`/a/b` -> `--a-b--`): one sessions folder per repository, as pi-host names it. | `src/base/settings.ts:246-248` |
| [`roleModel`](#interface-roleModel) | function | ×2 | ×3 | The model `role` runs on: the model of its `roleTier`. | `src/base/settings.ts:321-323` |
| [`saveSettings`](#interface-saveSettings) | function | ×2 | ×3 | Checks `settings` like `loadSettings`, drops unknown keys, writes atomically (temp file in the same dir + rename).… | `src/base/settings.ts:282-291` |
| [`taskCoderTier`](#interface-taskCoderTier) | function | ×2 | ×2 | DECISION GATE: Coder tier of a `tasks.start` task: factory, the supervisor's tier when its role's TASK_TIERS has it,… | `src/base/settings.ts:332-337` |
| [`threadHarness`](#interface-threadHarness) | function | ×2 | ×2 | The harness a thread of an agent on `tier` runs on: the configured one, else pi-bare. | `src/base/settings.ts:158-160` |
| [`EngineConfig`](#interface-EngineConfig) | type | ×1 | ×2 |  | `src/base/settings.ts:134` |
| [`ResolvedSettings`](#interface-ResolvedSettings) | type | ×1 | ×2 |  | `src/base/settings.ts:65` |
| [`TASK_TIERS`](#interface-TASK_TIERS) | constant | ×1 | ×1 | The tiers a `tasks.start` task may name, by its role. | `src/base/settings.ts:28` |
| [`coderModels`](#interface-coderModels) | function | ×1 | ×2 | The coder models of a wave's `specs`, by task; a task's tier the coder has not is refused. | `src/base/settings.ts:327-329` |
| [`loadDefaults`](#interface-loadDefaults) | function | ×1 | ×1 | The factory's default tiers and roles: every tier and role named. | `src/base/settings.ts:94-103` |
| [`settingsPath`](#interface-settingsPath) | function | ×1 | ×1 | `repo` is the primary checkout's absolute path. Encoded, so no two paths share a file. | `src/base/settings.ts:255-257` |
| [`AgentConfig`](#interface-AgentConfig) | interface | ×0 | ×0 | - `extensions`: pi `-e` sources after the factory entry: "npm:&lt;package>", "builtin:&lt;name>" or a path | `src/base/settings.ts:124-132` |
| [`DEFAULTS_PATH`](#interface-DEFAULTS_PATH) | constant | ×0 | ×0 |  | `src/base/settings.ts:91` |
| [`MAX_ROUNDS_LIMIT`](#interface-MAX_ROUNDS_LIMIT) | constant | ×0 | ×0 | DECISION GATE: Rounds limit: user settings `maxRounds` (default 2, at most MAX_ROUNDS_LIMIT) | `src/base/settings.ts:24` |
| [`ModelSettings`](#interface-ModelSettings) | type | ×0 | ×0 |  | `src/base/settings.ts:64` |
| [`SETTINGS`](#interface-SETTINGS) | constant | ×0 | ×0 | Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it. | `src/base/settings.ts:36-62` |
| [`Scope`](#interface-Scope) | type | ×0 | ×0 |  | `src/base/settings.ts:30` |
| [`agentDir`](#interface-agentDir) | function | ×0 | ×0 | Pi's agent dir: `PI_CODING_AGENT_DIR` (a leading `~` expanded), else `~/.pi/agent`. Read on every call. | `src/base/settings.ts:108-113` |
| [`checkSettings`](#interface-checkSettings) | function | ×0 | ×0 | The keys of `raw` that `scope` takes, checked; others dropped. Nothing is `{}`. `prefix` goes before a wrong key's name. | `src/base/settings.ts:79-89` |

<a id="interface-factoryHome"></a>

**`factoryHome`** · `src/base/settings.ts:236-238` · function · ×24 files · ×30 uses

```ts
export function factoryHome(): string
```

<a id="interface-resolveSettings"></a>

**`resolveSettings`** · `src/base/settings.ts:297-308` · function · ×10 files · ×12 uses

```ts
export function resolveSettings(layers: readonly StoredSettings[]): ResolvedSettings
```

Each key: the last layer that sets it, else the table's default. `models` and `roles`
merge per name over `defaults.yaml`.

<a id="interface-loadSettings"></a>

**`loadSettings`** · `src/base/settings.ts:268-276` · function · ×9 files · ×9 uses

```ts
export async function loadSettings(repo: string): Promise<StoredSettings>
```

A missing file is `{}`. An invalid file throws an `Error` naming the file and the wrong key.

<a id="interface-roleTier"></a>

**`roleTier`** · `src/base/settings.ts:312-318` · function · ×5 files · ×5 uses

```ts
export function roleTier(settings: ModelSettings, role: ModelRole, tier?: Tier): Tier
```

The tier `role` runs on. `tier`: a task's `model`, one of `roles.coder` (refused otherwise), absent its last.

<a id="interface-WAVE_TIERS"></a>

**`WAVE_TIERS`** · `src/base/settings.ts:26` · constant · ×4 files · ×5 uses

```ts
export const WAVE_TIERS: readonly Tier[]
```

The tiers a role and a wave's task may run on: mini serves only supervisor scouts and `tasks.start` tasks.

<a id="interface-agentConfig"></a>

**`agentConfig`** · `src/base/settings.ts:149-155` · function · ×3 files · ×4 uses

```ts
export function agentConfig(): AgentConfig
```

The shipped `agents` with each key the machine file sets replaced; `~/` expanded in every path.

<a id="interface-settingsSchema"></a>

**`settingsSchema`** · `src/base/settings.ts:72-74` · function · ×3 files · ×3 uses

```ts
export function settingsSchema(scope: Scope): Schema<StoredSettings>
```

The settings `scope` takes, each optional, no other key: an action's param and the check of a stored file.

<a id="interface-agentConfigPath"></a>

**`agentConfigPath`** · `src/base/settings.ts:144-146` · function · ×2 files · ×5 uses

```ts
export function agentConfigPath(): string
```

<a id="interface-factoryExtensions"></a>

**`factoryExtensions`** · `src/base/settings.ts:223-225` · function · ×2 files · ×2 uses

```ts
export function factoryExtensions(): string[]
```

Pi's `-e` sources of every factory pi in load order: the factory entry, then the configured extensions, an `npm:` one as its installed directory.

<a id="interface-registeredRepos"></a>

**`registeredRepos`** · `src/base/settings.ts:260-265` · function · ×2 files · ×5 uses

```ts
export async function registeredRepos(): Promise<string[]>
```

The repositories that have a settings file, sorted.

<a id="interface-releasesDir"></a>

**`releasesDir`** · `src/base/settings.ts:241-243` · function · ×2 files · ×15 uses

```ts
export function releasesDir(): string
```

The factory's releases (`src/release.ts`): its link `current` names the commit every runner and Pi's plugin run.

<a id="interface-repoDirName"></a>

**`repoDirName`** · `src/base/settings.ts:246-248` · function · ×2 files · ×2 uses

```ts
export function repoDirName(repo: string): string
```

Pi's directory name of a path (`/a/b` -> `--a-b--`): one sessions folder per repository, as pi-host names it.

<a id="interface-roleModel"></a>

**`roleModel`** · `src/base/settings.ts:321-323` · function · ×2 files · ×3 uses

```ts
export function roleModel(settings: ModelSettings, role: ModelRole, tier?: Tier): string
```

The model `role` runs on: the model of its `roleTier`.

<a id="interface-saveSettings"></a>

**`saveSettings`** · `src/base/settings.ts:282-291` · function · ×2 files · ×3 uses

```ts
export async function saveSettings(repo: string, settings: StoredSettings, by?: string): Promise<void>
```

Checks `settings` like `loadSettings`, drops unknown keys, writes atomically (temp file in the same dir + rename).
`by`: the Pi session that set them, stored for the other sessions' notifiers (`loadSettings` drops it).

<a id="interface-taskCoderTier"></a>

**`taskCoderTier`** · `src/base/settings.ts:332-337` · function · ×2 files · ×2 uses

```ts
export function taskCoderTier(settings: ModelSettings, role: TaskRole, tier?: Tier): Tier
```

DECISION GATE: Coder tier of a `tasks.start` task: factory, the supervisor's tier when its role's TASK_TIERS has it, else the `coder` role's default

<a id="interface-threadHarness"></a>

**`threadHarness`** · `src/base/settings.ts:158-160` · function · ×2 files · ×2 uses

```ts
export function threadHarness(tier: Tier): string
```

The harness a thread of an agent on `tier` runs on: the configured one, else pi-bare.

<a id="interface-EngineConfig"></a>

**`EngineConfig`** · `src/base/settings.ts:134` · type · ×1 files · ×2 uses

```ts
export type EngineConfig
```

<a id="interface-ResolvedSettings"></a>

**`ResolvedSettings`** · `src/base/settings.ts:65` · type · ×1 files · ×2 uses

```ts
export type ResolvedSettings
```

<a id="interface-TASK_TIERS"></a>

**`TASK_TIERS`** · `src/base/settings.ts:28` · constant · ×1 files · ×1 uses

```ts
export const TASK_TIERS: Record<TaskRole, readonly Tier[]>
```

The tiers a `tasks.start` task may name, by its role.

<a id="interface-coderModels"></a>

**`coderModels`** · `src/base/settings.ts:327-329` · function · ×1 files · ×2 uses

```ts
export function coderModels(settings: ModelSettings, specs: readonly { key: string; model?: Tier }[]): Record<string, string>
```

The coder models of a wave's `specs`, by task; a task's tier the coder has not is refused.

<a id="interface-loadDefaults"></a>

**`loadDefaults`** · `src/base/settings.ts:94-103` · function · ×1 files · ×1 uses

```ts
export function loadDefaults(path = DEFAULTS_PATH): ModelSettings
```

The factory's default tiers and roles: every tier and role named.

<a id="interface-settingsPath"></a>

**`settingsPath`** · `src/base/settings.ts:255-257` · function · ×1 files · ×1 uses

```ts
export function settingsPath(repo: string): string
```

`repo` is the primary checkout's absolute path. Encoded, so no two paths share a file.

<a id="interface-AgentConfig"></a>

**`AgentConfig`** · `src/base/settings.ts:124-132` · interface · ×0 files · ×0 uses

```ts
export interface AgentConfig
```

- `extensions`: pi `-e` sources after the factory entry: "npm:<package>", "builtin:<name>" or a path
- `readingTools`: loaded tools every role with an `otherTools` list sees beside it
- `hiddenTools`: tools no role sees
- `prompts`, `fastPrompts`: per role the fragment files leading its (fast-lane) system prompt
- `engine`: the machine's t3 engine (`base/engine.ts`): tool server, supervisor threads, transcripts; `agents: true`
  also runs every agent as a thread, else agents run on Pi
- `harnesses`: tier -> harness id of the threads the factory starts (`threadHarness`); absent: pi-bare

<a id="interface-DEFAULTS_PATH"></a>

**`DEFAULTS_PATH`** · `src/base/settings.ts:91` · constant · ×0 files · ×0 uses

```ts
export const DEFAULTS_PATH
```

<a id="interface-MAX_ROUNDS_LIMIT"></a>

**`MAX_ROUNDS_LIMIT`** · `src/base/settings.ts:24` · constant · ×0 files · ×0 uses

```ts
export const MAX_ROUNDS_LIMIT
```

DECISION GATE: Rounds limit: user settings `maxRounds` (default 2, at most MAX_ROUNDS_LIMIT)

<a id="interface-ModelSettings"></a>

**`ModelSettings`** · `src/base/settings.ts:64` · type · ×0 files · ×0 uses

```ts
export type ModelSettings
```

<a id="interface-SETTINGS"></a>

**`SETTINGS`** · `src/base/settings.ts:36-62` · constant · ×0 files · ×0 uses

```ts
export const SETTINGS: Record<string, { schema: Schema; default?: unknown; scopes: Scope[] }>
```

Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it.

<a id="interface-Scope"></a>

**`Scope`** · `src/base/settings.ts:30` · type · ×0 files · ×0 uses

```ts
export type Scope
```

<a id="interface-agentDir"></a>

**`agentDir`** · `src/base/settings.ts:108-113` · function · ×0 files · ×0 uses

```ts
export function agentDir(): string
```

Pi's agent dir: `PI_CODING_AGENT_DIR` (a leading `~` expanded), else `~/.pi/agent`. Read on every call.

<a id="interface-checkSettings"></a>

**`checkSettings`** · `src/base/settings.ts:79-89` · function · ×0 files · ×0 uses

```ts
export function checkSettings(raw: unknown, scope: Scope, prefix = ""): StoredSettings
```

The keys of `raw` that `scope` takes, checked; others dropped. Nothing is `{}`. `prefix` goes before a wrong key's name.
