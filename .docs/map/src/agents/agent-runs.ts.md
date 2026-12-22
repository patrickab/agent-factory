# `src/agents/agent-runs.ts`

Agent records (one jsonl line per launch per caller), the one session-file finder and the session-to-threads map.

Records live in `<factory home>/agents/<callerKey>.jsonl` (`<kind>-<encoded id|none>`). recordAgentLaunch is written only by runTaskCommand and runRoleChildOnce before startAgent; a rerun/follow-up appends another record of the same session. handleRecords is the one lookup by handle (or unique id prefix; ambiguous prefix is `invalid`); sessionFile finds `<time>_<id>.jsonl` in a session dir. sessionThreads/sessionThread/recordSessionThread are the one reader and writer of `<dir>/thread.json`, which lists a factory session's t3 threads for read-only roles and coders alike.

Consumes:
- factoryHome from src/base/settings.ts
- readJsonl, ifMissing, writeAtomic, FactoryError from src/base/util.ts
- SessionId type from harness-bridge
- AgentRole, AgentSession types

Provides:
- recordAgentLaunch, readAgentRecords, sessionRecords, agentSessions, agentSessionIds, handleRecords, sessionFile, latestSessionFile, callerKey
- sessionThreads(session): every engine session id of the session, oldest first (transcript and cost readers)
- sessionThread(session): the last one, the thread a run resumes; null without one
- recordSessionThread(session, thread | null): appends unless already last; null drops the entry
- AgentCaller, AgentRecord types

Invariants:
- Each record is one write so launches from different processes never tear a line
- Light on purpose: no views, waves or scouts imports (runner, reviewer child, pi-slot host and scripts load it)
- thread.json is read and written only here; recordSessionThread writes atomically but does not create the session dir
- A one-run role's session gains one thread per run; a coder's session keeps one

State:
- <factory home>/agents/<callerKey>.jsonl: agent records
- <session dir>/thread.json: factory session id -> engine session ids, oldest first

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
- [`src/agents/thread-transcript.ts`](thread-transcript.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](../pool/pi-slot-host-runner.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/task/commit-writer.ts`](../task/commit-writer.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/scout-caller.ts`](../wave/scout-caller.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`sessionFile`](#interface-sessionFile) | function | ×11 | ×19 | The session's file `&lt;time>_&lt;id>.jsonl` in its dir, null before it exists. | `src/agents/agent-runs.ts:79-82` |
| [`AgentCaller`](#interface-AgentCaller) | type | ×7 | ×17 | `id`: the task's, the wave's, the session's, the plan's store or the workspace's (null for a caller without one: the… | `src/agents/agent-runs.ts:22` |
| [`readAgentRecords`](#interface-readAgentRecords) | function | ×6 | ×8 | The caller's records in file order; none without a log. | `src/agents/agent-runs.ts:41-43` |
| [`agentSessions`](#interface-agentSessions) | function | ×5 | ×5 | The distinct sessions the records of `handle` name, in order of their first launch. | `src/agents/agent-runs.ts:56-58` |
| [`AgentRecord`](#interface-AgentRecord) | type | ×3 | ×4 | `handle`: `&lt;type>:&lt;id>` (`contexts.get`'s handle); `at`: the launch, ISO. | `src/agents/agent-runs.ts:24` |
| [`agentSessionIds`](#interface-agentSessionIds) | function | ×3 | ×4 | The Pi session ids of the distinct sessions of `handle`, oldest first. | `src/agents/agent-runs.ts:61-63` |
| [`callerKey`](#interface-callerKey) | function | ×3 | ×4 | The caller's file and directory name: `&lt;kind>-&lt;id URI-encoded>` (`none` for a caller without id). | `src/agents/agent-runs.ts:27-29` |
| [`recordAgentLaunch`](#interface-recordAgentLaunch) | function | ×3 | ×3 | Appends the record with one write, so launches from different processes never tear a line. | `src/agents/agent-runs.ts:35-38` |
| [`recordSessionThread`](#interface-recordSessionThread) | function | ×2 | ×2 | Appends `thread` to the session's threads unless it is already the last; null drops its entry. | `src/agents/agent-runs.ts:102-107` |
| [`sessionRecords`](#interface-sessionRecords) | function | ×2 | ×2 | The first record of each distinct session, in order: a rerun or follow-up appends a record of the same session. | `src/agents/agent-runs.ts:46-53` |
| [`sessionThread`](#interface-sessionThread) | function | ×2 | ×5 | The session's last t3 thread, the one a run resumes; null when it has none. | `src/agents/agent-runs.ts:97-99` |
| [`sessionThreads`](#interface-sessionThreads) | function | ×2 | ×2 | Every t3 thread of the session, oldest first; none when it has none. | `src/agents/agent-runs.ts:92-94` |
| [`handleRecords`](#interface-handleRecords) | function | ×1 | ×1 | Every record of the agent `&lt;type>:&lt;id>`, `id` its own or a unique prefix of it, over every caller's log; none without a… | `src/agents/agent-runs.ts:69-76` |
| [`latestSessionFile`](#interface-latestSessionFile) | function | ×0 | ×0 | The file of the latest session the records of `handle` name, null before its launch. | `src/agents/agent-runs.ts:110-113` |

<a id="interface-sessionFile"></a>

**`sessionFile`** · `src/agents/agent-runs.ts:79-82` · function · ×11 files · ×19 uses

```ts
export async function sessionFile(session: AgentSession): Promise<string | null>
```

The session's file `<time>_<id>.jsonl` in its dir, null before it exists.

<a id="interface-AgentCaller"></a>

**`AgentCaller`** · `src/agents/agent-runs.ts:22` · type · ×7 files · ×17 uses

```ts
export type AgentCaller
```

`id`: the task's, the wave's, the session's, the plan's store or the workspace's (null for a caller without one: the CLI).

<a id="interface-readAgentRecords"></a>

**`readAgentRecords`** · `src/agents/agent-runs.ts:41-43` · function · ×6 files · ×8 uses

```ts
export async function readAgentRecords(caller: AgentCaller): Promise<AgentRecord[]>
```

The caller's records in file order; none without a log.

<a id="interface-agentSessions"></a>

**`agentSessions`** · `src/agents/agent-runs.ts:56-58` · function · ×5 files · ×5 uses

```ts
export function agentSessions(records: readonly AgentRecord[], handle: string): AgentSession[]
```

The distinct sessions the records of `handle` name, in order of their first launch.

<a id="interface-AgentRecord"></a>

**`AgentRecord`** · `src/agents/agent-runs.ts:24` · type · ×3 files · ×4 uses

```ts
export type AgentRecord
```

`handle`: `<type>:<id>` (`contexts.get`'s handle); `at`: the launch, ISO.

<a id="interface-agentSessionIds"></a>

**`agentSessionIds`** · `src/agents/agent-runs.ts:61-63` · function · ×3 files · ×4 uses

```ts
export function agentSessionIds(records: readonly AgentRecord[], handle: string): string[]
```

The Pi session ids of the distinct sessions of `handle`, oldest first.

<a id="interface-callerKey"></a>

**`callerKey`** · `src/agents/agent-runs.ts:27-29` · function · ×3 files · ×4 uses

```ts
export function callerKey(caller: AgentCaller): string
```

The caller's file and directory name: `<kind>-<id URI-encoded>` (`none` for a caller without id).

<a id="interface-recordAgentLaunch"></a>

**`recordAgentLaunch`** · `src/agents/agent-runs.ts:35-38` · function · ×3 files · ×3 uses

```ts
export async function recordAgentLaunch(record: AgentRecord): Promise<void>
```

Appends the record with one write, so launches from different processes never tear a line.

<a id="interface-recordSessionThread"></a>

**`recordSessionThread`** · `src/agents/agent-runs.ts:102-107` · function · ×2 files · ×2 uses

```ts
export async function recordSessionThread(session: AgentSession, thread: SessionId | null): Promise<void>
```

Appends `thread` to the session's threads unless it is already the last; null drops its entry.

<a id="interface-sessionRecords"></a>

**`sessionRecords`** · `src/agents/agent-runs.ts:46-53` · function · ×2 files · ×2 uses

```ts
export function sessionRecords(records: readonly AgentRecord[]): AgentRecord[]
```

The first record of each distinct session, in order: a rerun or follow-up appends a record of the same session.

<a id="interface-sessionThread"></a>

**`sessionThread`** · `src/agents/agent-runs.ts:97-99` · function · ×2 files · ×5 uses

```ts
export async function sessionThread(session: AgentSession): Promise<SessionId | null>
```

The session's last t3 thread, the one a run resumes; null when it has none.

<a id="interface-sessionThreads"></a>

**`sessionThreads`** · `src/agents/agent-runs.ts:92-94` · function · ×2 files · ×2 uses

```ts
export async function sessionThreads(session: AgentSession): Promise<SessionId[]>
```

Every t3 thread of the session, oldest first; none when it has none.

<a id="interface-handleRecords"></a>

**`handleRecords`** · `src/agents/agent-runs.ts:69-76` · function · ×1 files · ×1 uses

```ts
export async function handleRecords(handle: string): Promise<AgentRecord[]>
```

Every record of the agent `<type>:<id>`, `id` its own or a unique prefix of it, over every caller's log; none without
a match. A prefix that matches more than one handle is `invalid`.

<a id="interface-latestSessionFile"></a>

**`latestSessionFile`** · `src/agents/agent-runs.ts:110-113` · function · ×0 files · ×0 uses

```ts
export async function latestSessionFile(records: readonly AgentRecord[], handle: string): Promise<string | null>
```

The file of the latest session the records of `handle` name, null before its launch.
