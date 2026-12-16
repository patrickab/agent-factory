# `src/pi/agent-values.ts`

Agent values a factory pi's tools and hooks read, taken only from the slot host's assignment file.

`agentValue(name)` reads the current assignment file (`FACTORY_PI_SLOT_ASSIGNMENT`, written by the pi-slot host) at every call, so a warm pi can serve the next agent. Without that env var (a user's own Pi) there are no values and `isFactoryPi()` is false. `agentChildEnv` builds a child env with every known agent value name removed from process.env and the assignment's values added.

Consumes:
- the assignment file {systemPrompt, values, startedAt}
- env-name constants from architect, orchestrator, reviewer, scouts, launch, session-inbox, agent-roles

Provides:
- ASSIGNMENT_ENV, REVIEW_WAVE_ENV, REVIEW_TASK_ENV, REVIEW_PLAN_ENV, AGENT_VALUE_NAMES
- agentValue, agentValues, agentChildEnv, assignmentSystemPrompt, assignmentStartedAt
- isFactoryPi, isScoutPi

Invariants:
- A missing assignment file reads as no values; a malformed one throws
- AGENT_VALUE_NAMES must list every variable an agent tool reads as an agent value, or it leaks into child envs

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)

## Imported by

- [`scripts/tool-sizes.ts`](../../scripts/tool-sizes.ts.md)
- [`src/pi/factory-agent.ts`](factory-agent.ts.md)
- [`src/pi/git-tool.ts`](git-tool.ts.md)
- [`src/pi/index.ts`](index.ts.md)
- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/scout-map-write.ts`](scout-map-write.ts.md)
- [`src/pi/scout-tool.ts`](scout-tool.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](../pool/pi-slot-host-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`agentValue`](#interface-agentValue) | function | ×5 | ×16 |  | `src/pi/agent-values.ts:72-76` |
| [`isFactoryPi`](#interface-isFactoryPi) | function | ×4 | ×9 | A user's own Pi session is not a factory pi. | `src/pi/agent-values.ts:110-112` |
| [`agentChildEnv`](#interface-agentChildEnv) | function | ×3 | ×6 | The environment of a child process an extension starts: the pi's own, its agent values from the assignment. | `src/pi/agent-values.ts:91-95` |
| [`AGENT_VALUE_NAMES`](#interface-AGENT_VALUE_NAMES) | constant | ×1 | ×1 | Every variable name an agent's tools or hooks read as an agent value. | `src/pi/agent-values.ts:24-44` |
| [`ASSIGNMENT_ENV`](#interface-ASSIGNMENT_ENV) | constant | ×1 | ×1 | Set only in the environment of a host's pi: the absolute path of the assignment file. | `src/pi/agent-values.ts:16` |
| [`REVIEW_PLAN_ENV`](#interface-REVIEW_PLAN_ENV) | constant | ×1 | ×1 |  | `src/pi/agent-values.ts:21` |
| [`REVIEW_TASK_ENV`](#interface-REVIEW_TASK_ENV) | constant | ×1 | ×1 |  | `src/pi/agent-values.ts:20` |
| [`REVIEW_WAVE_ENV`](#interface-REVIEW_WAVE_ENV) | constant | ×1 | ×1 | A wave reviewer's wave, task and plan store (`reviewer-tool.ts`). | `src/pi/agent-values.ts:19` |
| [`assignmentStartedAt`](#interface-assignmentStartedAt) | function | ×1 | ×1 |  | `src/pi/agent-values.ts:103-107` |
| [`assignmentSystemPrompt`](#interface-assignmentSystemPrompt) | function | ×1 | ×1 | The assignment's system prompt; undefined outside a host's pi or while there is no assignment. | `src/pi/agent-values.ts:98-101` |
| [`isScoutPi`](#interface-isScoutPi) | function | ×1 | ×1 | Whether this pi runs a scout: a scout starts no scout. | `src/pi/agent-values.ts:79-81` |
| [`agentValues`](#interface-agentValues) | function | ×0 | ×0 | Every current value, for the environment of a child process. | `src/pi/agent-values.ts:84-88` |

<a id="interface-agentValue"></a>

**`agentValue`** · `src/pi/agent-values.ts:72-76` · function · ×5 files · ×16 uses

```ts
export function agentValue(name: string): string | undefined
```

<a id="interface-isFactoryPi"></a>

**`isFactoryPi`** · `src/pi/agent-values.ts:110-112` · function · ×4 files · ×9 uses

```ts
export function isFactoryPi(): boolean
```

A user's own Pi session is not a factory pi.

<a id="interface-agentChildEnv"></a>

**`agentChildEnv`** · `src/pi/agent-values.ts:91-95` · function · ×3 files · ×6 uses

```ts
export function agentChildEnv(): Record<string, string | undefined>
```

The environment of a child process an extension starts: the pi's own, its agent values from the assignment.

<a id="interface-AGENT_VALUE_NAMES"></a>

**`AGENT_VALUE_NAMES`** · `src/pi/agent-values.ts:24-44` · constant · ×1 files · ×1 uses

```ts
export const AGENT_VALUE_NAMES: readonly string[]
```

Every variable name an agent's tools or hooks read as an agent value.

<a id="interface-ASSIGNMENT_ENV"></a>

**`ASSIGNMENT_ENV`** · `src/pi/agent-values.ts:16` · constant · ×1 files · ×1 uses

```ts
export const ASSIGNMENT_ENV
```

Set only in the environment of a host's pi: the absolute path of the assignment file.

<a id="interface-REVIEW_PLAN_ENV"></a>

**`REVIEW_PLAN_ENV`** · `src/pi/agent-values.ts:21` · constant · ×1 files · ×1 uses

```ts
export const REVIEW_PLAN_ENV
```

<a id="interface-REVIEW_TASK_ENV"></a>

**`REVIEW_TASK_ENV`** · `src/pi/agent-values.ts:20` · constant · ×1 files · ×1 uses

```ts
export const REVIEW_TASK_ENV
```

<a id="interface-REVIEW_WAVE_ENV"></a>

**`REVIEW_WAVE_ENV`** · `src/pi/agent-values.ts:19` · constant · ×1 files · ×1 uses

```ts
export const REVIEW_WAVE_ENV
```

A wave reviewer's wave, task and plan store (`reviewer-tool.ts`).

<a id="interface-assignmentStartedAt"></a>

**`assignmentStartedAt`** · `src/pi/agent-values.ts:103-107` · function · ×1 files · ×1 uses

```ts
export function assignmentStartedAt(): number
```

<a id="interface-assignmentSystemPrompt"></a>

**`assignmentSystemPrompt`** · `src/pi/agent-values.ts:98-101` · function · ×1 files · ×1 uses

```ts
export function assignmentSystemPrompt(): string | undefined
```

The assignment's system prompt; undefined outside a host's pi or while there is no assignment.

<a id="interface-isScoutPi"></a>

**`isScoutPi`** · `src/pi/agent-values.ts:79-81` · function · ×1 files · ×1 uses

```ts
export function isScoutPi(): boolean
```

Whether this pi runs a scout: a scout starts no scout.

<a id="interface-agentValues"></a>

**`agentValues`** · `src/pi/agent-values.ts:84-88` · function · ×0 files · ×0 uses

```ts
export function agentValues(): Record<string, string>
```

Every current value, for the environment of a child process.
