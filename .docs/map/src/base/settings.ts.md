# `src/base/settings.ts`

Per-repository settings table, committed-settings read, tier/role model resolution, agent config and factory home paths.

Owns the one `SETTINGS` table (schema, default, scopes repo/task/wave) and the strict repo-scope check. A repo's stored settings are the `settings` section of its `factory.yaml` at its default branch's tip, read through harness-bridge's `defaultBranch` and `readCommittedFile` (never the working tree or another branch); the whole committed file must also pass `parseFactoryConfig`. Also holds repository registration (an empty file per repo under `<factoryHome>/repos`), resolution of `models`/`roles` merged per name over `defaults.yaml`, the role tier/model DECISION GATEs, the agent configuration (`agents` key of defaults.yaml with `<factoryHome>/agents.yaml` replacing keys whole) and factory extensions.

Consumes:
- harness-bridge defaultBranch, readCommittedFile (the default-branch rule of its place resolver)
- harness-bridge piAgentDir: Pi's agent dir, the base of factoryHome and of `npm:` extension paths
- parseFactoryConfig from config.ts (which imports checkSettings back: a cycle, used only inside function bodies)
- defaults.yaml at repo root
- <factoryHome>/agents.yaml
- answers.ts tiers, roles, StoredSettings, SettingsSource
- pi-schema
- util.ts

Provides:
- SETTINGS, settingsSchema, checkSettings(raw, name), committedSettings (stored + source), loadSettings, resolveSettings, CommittedSettings
- registerRepo, registeredRepos
- roleTier, roleModel, coderModels, taskCoderTier, WAVE_TIERS, TASK_TIERS, MAX_ROUNDS_LIMIT
- agentConfig, agentConfigPath, factoryExtensions, factoryHome, releasesDir, repoDirName, loadDefaults, DEFAULTS_PATH
- threadHarness(tier): the configured harness of the tier, else "pi-bare"

Invariants:
- checkSettings is strict: an unknown key or a value outside its schema is FactoryError `invalid` naming the key
- committedSettings throws `invalid` when the committed factory.yaml as a whole fails parseFactoryConfig (e.g. a misspelt top-level key), not only its settings section
- No default branch, no factory.yaml there or no `settings` key: stored is {} (every value its default); source null without the file
- Nothing reads or writes a setting from `<factoryHome>/repos/<encoded>.yaml`: the file is only registration, its content never read; registerRepo writes it empty only for a new repo
- loadDefaults requires every tier and role named
- The factory has no agent-dir lookup of its own: factoryHome derives from harness-bridge's piAgentDir (PI_CODING_AGENT_DIR as given, a leading `~` is not expanded), read on every call, as is agentConfig, so tests and changed files reach the next launch
- The shipped defaults must set every agent key but `engine` and `harnesses`; a malformed one fails naming the file and key
- A coder task's tier must be one of roles.coder, default the last
- preview is kept for clients and never acted on

State:
- cachedDefaults: module-level cache of defaults.yaml models/roles
- repoValidator: compiled repo-scope validator, cached

Facts:
- outputReportTokens (default 25000) and outputStopTokens (default 100000) are repo-scope only, int >= 0, 0 turns that output limit off
- workspaceIdleDays (default 7) is repo-scope only, int >= 1: days without a workspaces.* call naming a workspace before the factory releases it (contract workspaces)

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](config.ts.md)
- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`scripts/migrate-repo-settings.ts`](../../scripts/migrate-repo-settings.ts.md)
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
- [`src/base/config.ts`](config.ts.md)
- [`src/base/dependency-checkouts.ts`](dependency-checkouts.ts.md)
- [`src/base/engine.ts`](engine.ts.md)
- [`src/base/models.ts`](models.ts.md)
- [`src/base/run-facts.ts`](run-facts.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notified.ts`](../notify/notified.ts.md)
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
- [`src/task/commit-writer.ts`](../task/commit-writer.ts.md)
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
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)
- [`src/workspace/workspace-review.ts`](../workspace/workspace-review.ts.md)
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`factoryHome`](#interface-factoryHome) | function | ×28 | ×36 |  | `src/base/settings.ts:232-234` |
| [`resolveSettings`](#interface-resolveSettings) | function | ×13 | ×15 | Each key: the last layer that sets it, else the table's default. `models` and `roles` merge per name over… | `src/base/settings.ts:303-314` |
| [`loadSettings`](#interface-loadSettings) | function | ×11 | ×11 | `committedSettings` without its source: what every reader of a repo's settings resolves over. | `src/base/settings.ts:295-297` |
| [`roleTier`](#interface-roleTier) | function | ×7 | ×7 | The tier `role` runs on. `tier`: a task's `model`, one of `roles.coder` (refused otherwise), absent its last. | `src/base/settings.ts:318-324` |
| [`WAVE_TIERS`](#interface-WAVE_TIERS) | constant | ×3 | ×4 | The tiers a role and a wave's task may run on: mini serves only supervisor scouts and `tasks.start` tasks. | `src/base/settings.ts:30` |
| [`agentConfig`](#interface-agentConfig) | function | ×3 | ×4 | The shipped `agents` with each key the machine file sets replaced; `~/` expanded in every path. | `src/base/settings.ts:145-151` |
| [`registeredRepos`](#interface-registeredRepos) | function | ×3 | ×6 | The registered repositories, sorted. | `src/base/settings.ts:261-266` |
| [`settingsSchema`](#interface-settingsSchema) | function | ×3 | ×3 | The settings `scope` takes, each optional, no other key: an action's param and the check of committed settings. | `src/base/settings.ts:81-83` |
| [`agentConfigPath`](#interface-agentConfigPath) | function | ×2 | ×5 |  | `src/base/settings.ts:140-142` |
| [`factoryExtensions`](#interface-factoryExtensions) | function | ×2 | ×2 | Pi's `-e` sources of every factory pi in load order: the factory entry, then the configured extensions, an `npm:` one… | `src/base/settings.ts:219-221` |
| [`registerRepo`](#interface-registerRepo) | function | ×2 | ×2 | Registers `repo` (a primary checkout): its registration file, empty. | `src/base/settings.ts:256-258` |
| [`releasesDir`](#interface-releasesDir) | function | ×2 | ×15 | The factory's releases (`src/release.ts`): its link `current` names the commit every runner and Pi's plugin run. | `src/base/settings.ts:237-239` |
| [`repoDirName`](#interface-repoDirName) | function | ×2 | ×2 | Pi's directory name of a path (`/a/b` -> `--a-b--`): one sessions folder per repository, as pi-host names it. | `src/base/settings.ts:242-244` |
| [`roleModel`](#interface-roleModel) | function | ×2 | ×3 | The model `role` runs on: the model of its `roleTier`. | `src/base/settings.ts:327-329` |
| [`taskCoderTier`](#interface-taskCoderTier) | function | ×2 | ×2 | DECISION GATE: Coder tier of a `tasks.start` task: factory, the supervisor's tier when its role's TASK_TIERS has it,… | `src/base/settings.ts:338-343` |
| [`threadHarness`](#interface-threadHarness) | function | ×2 | ×2 | The harness a thread of an agent on `tier` runs on: the configured one, else pi-bare. | `src/base/settings.ts:154-156` |
| [`EngineConfig`](#interface-EngineConfig) | type | ×1 | ×2 |  | `src/base/settings.ts:130` |
| [`ModelSettings`](#interface-ModelSettings) | type | ×1 | ×1 |  | `src/base/settings.ts:73` |
| [`ResolvedSettings`](#interface-ResolvedSettings) | type | ×1 | ×2 |  | `src/base/settings.ts:74` |
| [`SETTINGS`](#interface-SETTINGS) | constant | ×1 | ×2 | Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it. | `src/base/settings.ts:40-71` |
| [`TASK_TIERS`](#interface-TASK_TIERS) | constant | ×1 | ×1 | The tiers a `tasks.start` task may name, by its role. | `src/base/settings.ts:32` |
| [`checkSettings`](#interface-checkSettings) | function | ×1 | ×1 | `raw` as repo settings, nothing being `{}`; an unknown key or a value outside its schema is `invalid`, named after… | `src/base/settings.ts:88-92` |
| [`coderModels`](#interface-coderModels) | function | ×1 | ×2 | The coder models of a wave's `specs`, by task; a task's tier the coder has not is refused. | `src/base/settings.ts:333-335` |
| [`committedSettings`](#interface-committedSettings) | function | ×1 | ×1 | The `settings` section of `factory.yaml` at the tip of `repo`'s default branch; `{}` without a default branch, the file… | `src/base/settings.ts:277-292` |
| [`loadDefaults`](#interface-loadDefaults) | function | ×1 | ×1 | The factory's default tiers and roles: every tier and role named. | `src/base/settings.ts:97-107` |
| [`AgentConfig`](#interface-AgentConfig) | interface | ×0 | ×0 | - `extensions`: pi `-e` sources after the factory entry: "npm:&lt;package>", "builtin:&lt;name>" or a path | `src/base/settings.ts:120-128` |
| [`CommittedSettings`](#interface-CommittedSettings) | type | ×0 | ×0 | A repo's stored settings and where they come from; `source` null: no `factory.yaml` on a default branch. | `src/base/settings.ts:271` |
| [`DEFAULTS_PATH`](#interface-DEFAULTS_PATH) | constant | ×0 | ×0 |  | `src/base/settings.ts:94` |
| [`MAX_ROUNDS_LIMIT`](#interface-MAX_ROUNDS_LIMIT) | constant | ×0 | ×0 | DECISION GATE: Rounds limit: user settings `maxRounds` (default 2, at most MAX_ROUNDS_LIMIT) | `src/base/settings.ts:28` |
| [`Scope`](#interface-Scope) | type | ×0 | ×0 |  | `src/base/settings.ts:34` |

<a id="interface-factoryHome"></a>

**`factoryHome`** · `src/base/settings.ts:232-234` · function · ×28 files · ×36 uses

```ts
export function factoryHome(): string
```

<a id="interface-resolveSettings"></a>

**`resolveSettings`** · `src/base/settings.ts:303-314` · function · ×13 files · ×15 uses

```ts
export function resolveSettings(layers: readonly StoredSettings[]): ResolvedSettings
```

Each key: the last layer that sets it, else the table's default. `models` and `roles`
merge per name over `defaults.yaml`.

<a id="interface-loadSettings"></a>

**`loadSettings`** · `src/base/settings.ts:295-297` · function · ×11 files · ×11 uses

```ts
export async function loadSettings(repo: string): Promise<StoredSettings>
```

`committedSettings` without its source: what every reader of a repo's settings resolves over.

<a id="interface-roleTier"></a>

**`roleTier`** · `src/base/settings.ts:318-324` · function · ×7 files · ×7 uses

```ts
export function roleTier(settings: ModelSettings, role: ModelRole, tier?: Tier): Tier
```

The tier `role` runs on. `tier`: a task's `model`, one of `roles.coder` (refused otherwise), absent its last.

<a id="interface-WAVE_TIERS"></a>

**`WAVE_TIERS`** · `src/base/settings.ts:30` · constant · ×3 files · ×4 uses

```ts
export const WAVE_TIERS: readonly Tier[]
```

The tiers a role and a wave's task may run on: mini serves only supervisor scouts and `tasks.start` tasks.

<a id="interface-agentConfig"></a>

**`agentConfig`** · `src/base/settings.ts:145-151` · function · ×3 files · ×4 uses

```ts
export function agentConfig(): AgentConfig
```

The shipped `agents` with each key the machine file sets replaced; `~/` expanded in every path.

<a id="interface-registeredRepos"></a>

**`registeredRepos`** · `src/base/settings.ts:261-266` · function · ×3 files · ×6 uses

```ts
export async function registeredRepos(): Promise<string[]>
```

The registered repositories, sorted.

<a id="interface-settingsSchema"></a>

**`settingsSchema`** · `src/base/settings.ts:81-83` · function · ×3 files · ×3 uses

```ts
export function settingsSchema(scope: Scope): Schema<StoredSettings>
```

The settings `scope` takes, each optional, no other key: an action's param and the check of committed settings.

<a id="interface-agentConfigPath"></a>

**`agentConfigPath`** · `src/base/settings.ts:140-142` · function · ×2 files · ×5 uses

```ts
export function agentConfigPath(): string
```

<a id="interface-factoryExtensions"></a>

**`factoryExtensions`** · `src/base/settings.ts:219-221` · function · ×2 files · ×2 uses

```ts
export function factoryExtensions(): string[]
```

Pi's `-e` sources of every factory pi in load order: the factory entry, then the configured extensions, an `npm:` one as its installed directory.

<a id="interface-registerRepo"></a>

**`registerRepo`** · `src/base/settings.ts:256-258` · function · ×2 files · ×2 uses

```ts
export async function registerRepo(repo: string): Promise<void>
```

Registers `repo` (a primary checkout): its registration file, empty.

<a id="interface-releasesDir"></a>

**`releasesDir`** · `src/base/settings.ts:237-239` · function · ×2 files · ×15 uses

```ts
export function releasesDir(): string
```

The factory's releases (`src/release.ts`): its link `current` names the commit every runner and Pi's plugin run.

<a id="interface-repoDirName"></a>

**`repoDirName`** · `src/base/settings.ts:242-244` · function · ×2 files · ×2 uses

```ts
export function repoDirName(repo: string): string
```

Pi's directory name of a path (`/a/b` -> `--a-b--`): one sessions folder per repository, as pi-host names it.

<a id="interface-roleModel"></a>

**`roleModel`** · `src/base/settings.ts:327-329` · function · ×2 files · ×3 uses

```ts
export function roleModel(settings: ModelSettings, role: ModelRole, tier?: Tier): string
```

The model `role` runs on: the model of its `roleTier`.

<a id="interface-taskCoderTier"></a>

**`taskCoderTier`** · `src/base/settings.ts:338-343` · function · ×2 files · ×2 uses

```ts
export function taskCoderTier(settings: ModelSettings, role: TaskRole, tier?: Tier): Tier
```

DECISION GATE: Coder tier of a `tasks.start` task: factory, the supervisor's tier when its role's TASK_TIERS has it, else the `coder` role's default

<a id="interface-threadHarness"></a>

**`threadHarness`** · `src/base/settings.ts:154-156` · function · ×2 files · ×2 uses

```ts
export function threadHarness(tier: Tier): string
```

The harness a thread of an agent on `tier` runs on: the configured one, else pi-bare.

<a id="interface-EngineConfig"></a>

**`EngineConfig`** · `src/base/settings.ts:130` · type · ×1 files · ×2 uses

```ts
export type EngineConfig
```

<a id="interface-ModelSettings"></a>

**`ModelSettings`** · `src/base/settings.ts:73` · type · ×1 files · ×1 uses

```ts
export type ModelSettings
```

<a id="interface-ResolvedSettings"></a>

**`ResolvedSettings`** · `src/base/settings.ts:74` · type · ×1 files · ×2 uses

```ts
export type ResolvedSettings
```

<a id="interface-SETTINGS"></a>

**`SETTINGS`** · `src/base/settings.ts:40-71` · constant · ×1 files · ×2 uses

```ts
export const SETTINGS: Record<string, { schema: Schema; default?: unknown; scopes: Scope[] }>
```

Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it.

<a id="interface-TASK_TIERS"></a>

**`TASK_TIERS`** · `src/base/settings.ts:32` · constant · ×1 files · ×1 uses

```ts
export const TASK_TIERS: Record<TaskRole, readonly Tier[]>
```

The tiers a `tasks.start` task may name, by its role.

<a id="interface-checkSettings"></a>

**`checkSettings`** · `src/base/settings.ts:88-92` · function · ×1 files · ×1 uses

```ts
export function checkSettings(raw: unknown, name = "settings"): StoredSettings
```

`raw` as repo settings, nothing being `{}`; an unknown key or a value outside its schema is `invalid`, named after `name`.

<a id="interface-coderModels"></a>

**`coderModels`** · `src/base/settings.ts:333-335` · function · ×1 files · ×2 uses

```ts
export function coderModels(settings: ModelSettings, specs: readonly { key: string; model?: Tier }[]): Record<string, string>
```

The coder models of a wave's `specs`, by task; a task's tier the coder has not is refused.

<a id="interface-committedSettings"></a>

**`committedSettings`** · `src/base/settings.ts:277-292` · function · ×1 files · ×1 uses

```ts
export async function committedSettings(repo: string): Promise<CommittedSettings>
```

The `settings` section of `factory.yaml` at the tip of `repo`'s default branch; `{}` without a default branch, the
file or the section. Throws `invalid` naming the key when the committed file is wrong.

<a id="interface-loadDefaults"></a>

**`loadDefaults`** · `src/base/settings.ts:97-107` · function · ×1 files · ×1 uses

```ts
export function loadDefaults(path = DEFAULTS_PATH): ModelSettings
```

The factory's default tiers and roles: every tier and role named.

<a id="interface-AgentConfig"></a>

**`AgentConfig`** · `src/base/settings.ts:120-128` · interface · ×0 files · ×0 uses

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

<a id="interface-CommittedSettings"></a>

**`CommittedSettings`** · `src/base/settings.ts:271` · type · ×0 files · ×0 uses

```ts
export type CommittedSettings
```

A repo's stored settings and where they come from; `source` null: no `factory.yaml` on a default branch.

<a id="interface-DEFAULTS_PATH"></a>

**`DEFAULTS_PATH`** · `src/base/settings.ts:94` · constant · ×0 files · ×0 uses

```ts
export const DEFAULTS_PATH
```

<a id="interface-MAX_ROUNDS_LIMIT"></a>

**`MAX_ROUNDS_LIMIT`** · `src/base/settings.ts:28` · constant · ×0 files · ×0 uses

```ts
export const MAX_ROUNDS_LIMIT
```

DECISION GATE: Rounds limit: user settings `maxRounds` (default 2, at most MAX_ROUNDS_LIMIT)

<a id="interface-Scope"></a>

**`Scope`** · `src/base/settings.ts:34` · type · ×0 files · ×0 uses

```ts
export type Scope
```
