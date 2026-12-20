# `src/pi/agent-values.ts`

Agent values a factory agent's tools and hooks read, from the slot host's assignment file.

`agentValue(name)` reads only the file named by env FACTORY_PI_SLOT_ASSIGNMENT, at every call, so a warm pi can serve the next agent. It never looks up a thread by session id itself: for a t3 thread's tool call, agent-call.ts first points that env var at the thread record file (same shape as an assignment plus role and workspace). Without the env var (a user's own Pi, or a pi-bare thread whose Pi environment does not carry it) there are no values and isFactoryPi() is false.

Consumes:
- the assignment file or thread record {systemPrompt, values, startedAt, ...}
- env-name constants from architect, orchestrator, reviewer, review-browser, scouts, launch, session-inbox, agent-roles

Provides:
- ASSIGNMENT_ENV, REVIEW_WAVE_ENV, REVIEW_TASK_ENV, REVIEW_PLAN_ENV, AGENT_VALUE_NAMES
- agentValue, agentValues, agentChildEnv, assignmentSystemPrompt, assignmentStartedAt
- isFactoryPi, isScoutPi

Invariants:
- A missing assignment file reads as no values; a malformed one throws
- AGENT_VALUE_NAMES must list every variable an agent tool reads as an agent value, or it leaks into child envs
- isFactoryPi is `ASSIGNMENT_ENV in process.env`: the only thing that makes pi/index.ts choose the task kind at start

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/review-browser.ts`](../task/review-browser.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)

## Imported by

- [`scripts/tool-sizes.ts`](../../scripts/tool-sizes.ts.md)
- [`src/agent-call.ts`](../agent-call.ts.md)
- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/factory-agent.ts`](factory-agent.ts.md)
- [`src/pi/git-tool.ts`](git-tool.ts.md)
- [`src/pi/index.ts`](index.ts.md)
- [`src/pi/read-only-bash.ts`](read-only-bash.ts.md)
- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/scout-tool.ts`](scout-tool.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](../pool/pi-slot-host-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`agentChildEnv`](#interface-agentChildEnv) | function | ×5 | ×9 | The environment of a child process an extension starts: the pi's own, its agent values from the assignment. | `src/pi/agent-values.ts:96-100` |
| [`agentValue`](#interface-agentValue) | function | ×4 | ×19 |  | `src/pi/agent-values.ts:77-81` |
| [`isFactoryPi`](#interface-isFactoryPi) | function | ×4 | ×9 | A user's own Pi session is not a factory pi. | `src/pi/agent-values.ts:115-117` |
| [`ASSIGNMENT_ENV`](#interface-ASSIGNMENT_ENV) | constant | ×2 | ×2 | Set only in the environment of a host's pi (and by an agent call): the absolute path of the assignment file. | `src/pi/agent-values.ts:18` |
| [`isScoutPi`](#interface-isScoutPi) | function | ×2 | ×2 | Whether this pi runs a scout: a scout starts no scout. | `src/pi/agent-values.ts:84-86` |
| [`AGENT_VALUE_NAMES`](#interface-AGENT_VALUE_NAMES) | constant | ×1 | ×1 | Every variable name an agent's tools or hooks read as an agent value. | `src/pi/agent-values.ts:26-49` |
| [`REVIEW_PLAN_ENV`](#interface-REVIEW_PLAN_ENV) | constant | ×1 | ×1 |  | `src/pi/agent-values.ts:23` |
| [`REVIEW_TASK_ENV`](#interface-REVIEW_TASK_ENV) | constant | ×1 | ×1 |  | `src/pi/agent-values.ts:22` |
| [`REVIEW_WAVE_ENV`](#interface-REVIEW_WAVE_ENV) | constant | ×1 | ×1 | A wave reviewer's wave, task and plan store (`reviewer-tool.ts`). | `src/pi/agent-values.ts:21` |
| [`assignmentStartedAt`](#interface-assignmentStartedAt) | function | ×1 | ×1 |  | `src/pi/agent-values.ts:108-112` |
| [`assignmentSystemPrompt`](#interface-assignmentSystemPrompt) | function | ×1 | ×1 | The assignment's system prompt; undefined outside a host's pi or while there is no assignment. | `src/pi/agent-values.ts:103-106` |
| [`agentValues`](#interface-agentValues) | function | ×0 | ×0 | Every current value, for the environment of a child process. | `src/pi/agent-values.ts:89-93` |

<a id="interface-agentChildEnv"></a>

**`agentChildEnv`** · `src/pi/agent-values.ts:96-100` · function · ×5 files · ×9 uses

```ts
export function agentChildEnv(): Record<string, string | undefined>
```

The environment of a child process an extension starts: the pi's own, its agent values from the assignment.

<a id="interface-agentValue"></a>

**`agentValue`** · `src/pi/agent-values.ts:77-81` · function · ×4 files · ×19 uses

```ts
export function agentValue(name: string): string | undefined
```

<a id="interface-isFactoryPi"></a>

**`isFactoryPi`** · `src/pi/agent-values.ts:115-117` · function · ×4 files · ×9 uses

```ts
export function isFactoryPi(): boolean
```

A user's own Pi session is not a factory pi.

<a id="interface-ASSIGNMENT_ENV"></a>

**`ASSIGNMENT_ENV`** · `src/pi/agent-values.ts:18` · constant · ×2 files · ×2 uses

```ts
export const ASSIGNMENT_ENV
```

Set only in the environment of a host's pi (and by an agent call): the absolute path of the assignment file.

<a id="interface-isScoutPi"></a>

**`isScoutPi`** · `src/pi/agent-values.ts:84-86` · function · ×2 files · ×2 uses

```ts
export function isScoutPi(): boolean
```

Whether this pi runs a scout: a scout starts no scout.

<a id="interface-AGENT_VALUE_NAMES"></a>

**`AGENT_VALUE_NAMES`** · `src/pi/agent-values.ts:26-49` · constant · ×1 files · ×1 uses

```ts
export const AGENT_VALUE_NAMES: readonly string[]
```

Every variable name an agent's tools or hooks read as an agent value.

<a id="interface-REVIEW_PLAN_ENV"></a>

**`REVIEW_PLAN_ENV`** · `src/pi/agent-values.ts:23` · constant · ×1 files · ×1 uses

```ts
export const REVIEW_PLAN_ENV
```

<a id="interface-REVIEW_TASK_ENV"></a>

**`REVIEW_TASK_ENV`** · `src/pi/agent-values.ts:22` · constant · ×1 files · ×1 uses

```ts
export const REVIEW_TASK_ENV
```

<a id="interface-REVIEW_WAVE_ENV"></a>

**`REVIEW_WAVE_ENV`** · `src/pi/agent-values.ts:21` · constant · ×1 files · ×1 uses

```ts
export const REVIEW_WAVE_ENV
```

A wave reviewer's wave, task and plan store (`reviewer-tool.ts`).

<a id="interface-assignmentStartedAt"></a>

**`assignmentStartedAt`** · `src/pi/agent-values.ts:108-112` · function · ×1 files · ×1 uses

```ts
export function assignmentStartedAt(): number
```

<a id="interface-assignmentSystemPrompt"></a>

**`assignmentSystemPrompt`** · `src/pi/agent-values.ts:103-106` · function · ×1 files · ×1 uses

```ts
export function assignmentSystemPrompt(): string | undefined
```

The assignment's system prompt; undefined outside a host's pi or while there is no assignment.

<a id="interface-agentValues"></a>

**`agentValues`** · `src/pi/agent-values.ts:89-93` · function · ×0 files · ×0 uses

```ts
export function agentValues(): Record<string, string>
```

Every current value, for the environment of a child process.
