# `src/agents/agent-runs.ts`

Agent records: one jsonl line per agent launch per caller, plus the one session-file finder.

Records live in `<factory home>/agents/<callerKey>.jsonl` (`<kind>-<encoded id|none>`). recordAgentLaunch is written only by runTaskCommand and runRoleChildOnce before startAgent; a rerun/follow-up appends another record of the same session. handleRecords is the one lookup by handle (or unique id prefix; ambiguous prefix is `invalid`); sessionFile finds `<time>_<id>.jsonl` in a session dir; latestSessionFile gives the latest session of a handle.

Consumes:
- factoryHome from src/base/settings.ts
- readJsonl, ifMissing, FactoryError from src/base/util.ts
- AgentRole, AgentSession types

Provides:
- recordAgentLaunch, readAgentRecords, sessionRecords, agentSessions, handleRecords, sessionFile, latestSessionFile, callerKey
- AgentCaller, AgentRecord types

Invariants:
- Each record is one write so launches from different processes never tear a line
- Light on purpose: no views, waves or scouts imports (runner, reviewer child, pi-slot host and scripts load it)

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-contexts.ts`](agent-contexts.ts.md)
- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/actions-contexts.ts`](../actions/actions-contexts.ts.md)
- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/scout-runner.ts`](scout-runner.ts.md)
- [`src/agents/scouts.ts`](scouts.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](../pool/pi-slot-host-runner.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/scout-caller.ts`](../wave/scout-caller.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`sessionFile`](#interface-sessionFile) | function | ×12 | ×18 | The session's file `&lt;time>_&lt;id>.jsonl` in its dir, null before it exists. | `src/agents/agent-runs.ts:75-78` |
| [`AgentCaller`](#interface-AgentCaller) | type | ×6 | ×16 | `id`: the task's, the wave's, the session's, or the plan's store (null for a caller without one: the CLI). | `src/agents/agent-runs.ts:18` |
| [`readAgentRecords`](#interface-readAgentRecords) | function | ×6 | ×8 | The caller's records in file order; none without a log. | `src/agents/agent-runs.ts:37-39` |
| [`latestSessionFile`](#interface-latestSessionFile) | function | ×4 | ×4 | The file of the latest session the records of `handle` name, null before its launch. | `src/agents/agent-runs.ts:81-84` |
| [`AgentRecord`](#interface-AgentRecord) | type | ×3 | ×4 | `handle`: `&lt;type>:&lt;id>` (`contexts.get`'s handle); `at`: the launch, ISO. | `src/agents/agent-runs.ts:20` |
| [`agentSessionIds`](#interface-agentSessionIds) | function | ×3 | ×4 | The Pi session ids of the distinct sessions of `handle`, oldest first. | `src/agents/agent-runs.ts:57-59` |
| [`callerKey`](#interface-callerKey) | function | ×3 | ×4 | The caller's file and directory name: `&lt;kind>-&lt;id URI-encoded>` (`none` for a caller without id). | `src/agents/agent-runs.ts:23-25` |
| [`recordAgentLaunch`](#interface-recordAgentLaunch) | function | ×3 | ×3 | Appends the record with one write, so launches from different processes never tear a line. | `src/agents/agent-runs.ts:31-34` |
| [`sessionRecords`](#interface-sessionRecords) | function | ×2 | ×2 | The first record of each distinct session, in order: a rerun or follow-up appends a record of the same session. | `src/agents/agent-runs.ts:42-49` |
| [`agentSessions`](#interface-agentSessions) | function | ×1 | ×1 | The distinct sessions the records of `handle` name, in order of their first launch. | `src/agents/agent-runs.ts:52-54` |
| [`handleRecords`](#interface-handleRecords) | function | ×1 | ×1 | Every record of the agent `&lt;type>:&lt;id>`, `id` its own or a unique prefix of it, over every caller's log; none without a… | `src/agents/agent-runs.ts:65-72` |

<a id="interface-sessionFile"></a>

**`sessionFile`** · `src/agents/agent-runs.ts:75-78` · function · ×12 files · ×18 uses

```ts
export async function sessionFile(session: AgentSession): Promise<string | null>
```

The session's file `<time>_<id>.jsonl` in its dir, null before it exists.

<a id="interface-AgentCaller"></a>

**`AgentCaller`** · `src/agents/agent-runs.ts:18` · type · ×6 files · ×16 uses

```ts
export type AgentCaller
```

`id`: the task's, the wave's, the session's, or the plan's store (null for a caller without one: the CLI).

<a id="interface-readAgentRecords"></a>

**`readAgentRecords`** · `src/agents/agent-runs.ts:37-39` · function · ×6 files · ×8 uses

```ts
export async function readAgentRecords(caller: AgentCaller): Promise<AgentRecord[]>
```

The caller's records in file order; none without a log.

<a id="interface-latestSessionFile"></a>

**`latestSessionFile`** · `src/agents/agent-runs.ts:81-84` · function · ×4 files · ×4 uses

```ts
export async function latestSessionFile(records: readonly AgentRecord[], handle: string): Promise<string | null>
```

The file of the latest session the records of `handle` name, null before its launch.

<a id="interface-AgentRecord"></a>

**`AgentRecord`** · `src/agents/agent-runs.ts:20` · type · ×3 files · ×4 uses

```ts
export type AgentRecord
```

`handle`: `<type>:<id>` (`contexts.get`'s handle); `at`: the launch, ISO.

<a id="interface-agentSessionIds"></a>

**`agentSessionIds`** · `src/agents/agent-runs.ts:57-59` · function · ×3 files · ×4 uses

```ts
export function agentSessionIds(records: readonly AgentRecord[], handle: string): string[]
```

The Pi session ids of the distinct sessions of `handle`, oldest first.

<a id="interface-callerKey"></a>

**`callerKey`** · `src/agents/agent-runs.ts:23-25` · function · ×3 files · ×4 uses

```ts
export function callerKey(caller: AgentCaller): string
```

The caller's file and directory name: `<kind>-<id URI-encoded>` (`none` for a caller without id).

<a id="interface-recordAgentLaunch"></a>

**`recordAgentLaunch`** · `src/agents/agent-runs.ts:31-34` · function · ×3 files · ×3 uses

```ts
export async function recordAgentLaunch(record: AgentRecord): Promise<void>
```

Appends the record with one write, so launches from different processes never tear a line.

<a id="interface-sessionRecords"></a>

**`sessionRecords`** · `src/agents/agent-runs.ts:42-49` · function · ×2 files · ×2 uses

```ts
export function sessionRecords(records: readonly AgentRecord[]): AgentRecord[]
```

The first record of each distinct session, in order: a rerun or follow-up appends a record of the same session.

<a id="interface-agentSessions"></a>

**`agentSessions`** · `src/agents/agent-runs.ts:52-54` · function · ×1 files · ×1 uses

```ts
export function agentSessions(records: readonly AgentRecord[], handle: string): AgentSession[]
```

The distinct sessions the records of `handle` name, in order of their first launch.

<a id="interface-handleRecords"></a>

**`handleRecords`** · `src/agents/agent-runs.ts:65-72` · function · ×1 files · ×1 uses

```ts
export async function handleRecords(handle: string): Promise<AgentRecord[]>
```

Every record of the agent `<type>:<id>`, `id` its own or a unique prefix of it, over every caller's log; none without
a match. A prefix that matches more than one handle is `invalid`.
