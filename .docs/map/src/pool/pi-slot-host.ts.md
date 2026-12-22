# `src/pool/pi-slot-host.ts`

Caller side of a pi-slot host: runs one agent assignment through its socket and records the launch's run facts.

Defines the socket protocol (Assignment, CallerLine, HostLine, RunEnd, AgentRun) and `startAgent`, which makes sure a host built from the installed code exists (starting or replacing it by `codeStamp`), connects to host.sock and sends the assignment. `SocketRun` turns host lines into an event iterator, idle(), message/reply/abort/close. `recordLaunch` is the one recorder of a launch's run facts for both launch points (task runner and role child).

Consumes:
- A lease (slot.dir, slot.hostLock, release) from pi-slots.ts
- lockFile/lockHeld/startRunner (base/lock.ts), stopProcesses/onPath (base/spawn.ts)
- factoryExtensions() from base/settings.ts
- recordRunFact, PromptPartInput from base/run-facts.ts
- ProviderEventKind type from src/answers.ts
- pi-slot-host-runner.ts as the spawned runner

Provides:
- startAgent, AgentRun, Assignment, HostLease, RunEnd, PiEvent
- CallerLine/HostLine wire types
- hostPaths (files of a host, all in dirname(hostLock))
- codeStamp (pi path+mtime, factory release, each extension's version/mtime)
- recordLaunch, LaunchSubject, SlotWait, LaunchRecord: launch fact, slot_wait/agent spans, provider events
- RATE_LIMIT_PATTERN, isAssistantEnd

Invariants:
- One socket connection is one assignment; a connection closing without `close` counts as a close
- A host whose stamp differs from codeStamp() is stopped and replaced, so a promotion (new release id) replaces a host at its next launch
- Socket path must be under the 108-byte unix limit, else `invalid`
- An `end` line counts only when its `handled` equals the messages this caller sent
- AgentRun.close always releases the lease
- recordLaunch awaits the launch fact: it must run before startAgent so the session's later facts find its wave
- Spans are recorded only for a launch with a wave; LaunchRecord.exited awaits every pending fact write
- recordLaunch never throws (recordRunFact logs failed writes)

Facts:
- Host start waits up to 60 s for host.json; a host that exits reports the last 20 log lines
- RUNNER_PATH uses import.meta.dirname because Bun's import.meta.dir is wrong inside Pi
- codeStamp throws `failed` when a configured extension is missing
- Provider events: auto_retry_start is retry; an assistant stop other than stop/toolUse/aborted is stop_reason, plus rate_limit/overload/provider_error for an error stop
- slow_response: turn_start (or a retry's start plus its delay) to the assistant message_end over SLOW_RESPONSE_LIMIT_MS (180 s)
- Model and provider split at the first `/` of AgentLaunch.model
- Release id: the code root's folder name when it sits in a `releases` folder (a git-archive release has no git HEAD), else the checkout's git HEAD
- import.meta.dirname is a realpath: Bun and Pi resolve the `releases/current` link at load, so a process keeps the release it loaded

## Directory

- [`src/pool/`](../pool.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/agents/thread-transcript.ts`](../agents/thread-transcript.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](pi-slot-host-runner.ts.md)
- [`src/task/commit-writer.ts`](../task/commit-writer.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`PiEvent`](#interface-PiEvent) | type | ×10 | ×30 | One object of pi's rpc stdout, unchanged. | `src/pool/pi-slot-host.ts:38` |
| [`Assignment`](#interface-Assignment) | interface | ×3 | ×6 |  | `src/pool/pi-slot-host.ts:26-35` |
| [`isAssistantEnd`](#interface-isAssistantEnd) | constant | ×3 | ×3 |  | `src/pool/pi-slot-host.ts:335` |
| [`AgentRun`](#interface-AgentRun) | interface | ×2 | ×3 |  | `src/pool/pi-slot-host.ts:50-58` |
| [`RunEnd`](#interface-RunEnd) | interface | ×2 | ×6 |  | `src/pool/pi-slot-host.ts:40-43` |
| [`SlotWait`](#interface-SlotWait) | interface | ×2 | ×2 | When a launch asked for its pi-slot and when it got it, ISO. | `src/pool/pi-slot-host.ts:296-299` |
| [`recordLaunch`](#interface-recordLaunch) | function | ×2 | ×2 | Records the `launch` fact of `assignment` (awaited: call it before `startAgent`) and the slot wait before it; the… | `src/pool/pi-slot-host.ts:341-375` |
| [`startAgent`](#interface-startAgent) | function | ×2 | ×2 | Runs `assignment` in the slot's warm pi, starting or replacing its host first when needed. | `src/pool/pi-slot-host.ts:134-150` |
| [`CallerLine`](#interface-CallerLine) | type | ×1 | ×2 | What the caller sends the host. | `src/pool/pi-slot-host.ts:61-66` |
| [`HostLine`](#interface-HostLine) | type | ×1 | ×1 | What the host sends the caller; `handled` counts the assignment and the messages the host took so far. | `src/pool/pi-slot-host.ts:69-74` |
| [`LaunchRecord`](#interface-LaunchRecord) | interface | ×1 | ×2 | A recorded launch: give it every event of the agent, then its exit. | `src/pool/pi-slot-host.ts:302-305` |
| [`RATE_LIMIT_PATTERN`](#interface-RATE_LIMIT_PATTERN) | constant | ×1 | ×1 |  | `src/pool/pi-slot-host.ts:309` |
| [`codeStamp`](#interface-codeStamp) | function | ×1 | ×1 | The code a host runs: `pi` on PATH, the factory's release and every factory extension source. | `src/pool/pi-slot-host.ts:118-123` |
| [`hostPaths`](#interface-hostPaths) | function | ×1 | ×1 | The files of a slot's host, all in its own folder `dirname(hostLock)`. | `src/pool/pi-slot-host.ts:92-102` |
| [`HostFile`](#interface-HostFile) | interface | ×0 | ×0 | The contents of `host.json`, written once the host listens. | `src/pool/pi-slot-host.ts:77-80` |
| [`HostLease`](#interface-HostLease) | interface | ×0 | ×0 |  | `src/pool/pi-slot-host.ts:45-48` |
| [`LaunchSubject`](#interface-LaunchSubject) | interface | ×0 | ×0 | Whom a launch works for, as its run facts name it; `agent` is its `&lt;type>:&lt;id>` handle. | `src/pool/pi-slot-host.ts:288-293` |

<a id="interface-PiEvent"></a>

**`PiEvent`** · `src/pool/pi-slot-host.ts:38` · type · ×10 files · ×30 uses

```ts
export type PiEvent
```

One object of pi's rpc stdout, unchanged.

<a id="interface-Assignment"></a>

**`Assignment`** · `src/pool/pi-slot-host.ts:26-35` · interface · ×3 files · ×6 uses

```ts
export interface Assignment
```

<a id="interface-isAssistantEnd"></a>

**`isAssistantEnd`** · `src/pool/pi-slot-host.ts:335` · constant · ×3 files · ×3 uses

```ts
export const isAssistantEnd
```

<a id="interface-AgentRun"></a>

**`AgentRun`** · `src/pool/pi-slot-host.ts:50-58` · interface · ×2 files · ×3 uses

```ts
export interface AgentRun
```

<a id="interface-RunEnd"></a>

**`RunEnd`** · `src/pool/pi-slot-host.ts:40-43` · interface · ×2 files · ×6 uses

```ts
export interface RunEnd
```

<a id="interface-SlotWait"></a>

**`SlotWait`** · `src/pool/pi-slot-host.ts:296-299` · interface · ×2 files · ×2 uses

```ts
export interface SlotWait
```

When a launch asked for its pi-slot and when it got it, ISO.

<a id="interface-recordLaunch"></a>

**`recordLaunch`** · `src/pool/pi-slot-host.ts:341-375` · function · ×2 files · ×2 uses

```ts
export async function recordLaunch(subject: LaunchSubject, assignment: Assignment, parts: PromptPartInput[], slotWait: SlotWait | null): Promise<LaunchRecord>
```

Records the `launch` fact of `assignment` (awaited: call it before `startAgent`) and the slot wait before it; the
answer records the provider events of the agent's events and, at its exit, its agent span. Never throws.

<a id="interface-startAgent"></a>

**`startAgent`** · `src/pool/pi-slot-host.ts:134-150` · function · ×2 files · ×2 uses

```ts
export async function startAgent(lease: HostLease, assignment: Assignment): Promise<AgentRun>
```

Runs `assignment` in the slot's warm pi, starting or replacing its host first when needed.

<a id="interface-CallerLine"></a>

**`CallerLine`** · `src/pool/pi-slot-host.ts:61-66` · type · ×1 files · ×2 uses

```ts
export type CallerLine
```

What the caller sends the host.

<a id="interface-HostLine"></a>

**`HostLine`** · `src/pool/pi-slot-host.ts:69-74` · type · ×1 files · ×1 uses

```ts
export type HostLine
```

What the host sends the caller; `handled` counts the assignment and the messages the host took so far.

<a id="interface-LaunchRecord"></a>

**`LaunchRecord`** · `src/pool/pi-slot-host.ts:302-305` · interface · ×1 files · ×2 uses

```ts
export interface LaunchRecord
```

A recorded launch: give it every event of the agent, then its exit.

<a id="interface-RATE_LIMIT_PATTERN"></a>

**`RATE_LIMIT_PATTERN`** · `src/pool/pi-slot-host.ts:309` · constant · ×1 files · ×1 uses

```ts
export const RATE_LIMIT_PATTERN
```

<a id="interface-codeStamp"></a>

**`codeStamp`** · `src/pool/pi-slot-host.ts:118-123` · function · ×1 files · ×1 uses

```ts
export function codeStamp(): string
```

The code a host runs: `pi` on PATH, the factory's release and every factory extension source.

<a id="interface-hostPaths"></a>

**`hostPaths`** · `src/pool/pi-slot-host.ts:92-102` · function · ×1 files · ×1 uses

```ts
export function hostPaths(hostLock: string)
```

The files of a slot's host, all in its own folder `dirname(hostLock)`.

<a id="interface-HostFile"></a>

**`HostFile`** · `src/pool/pi-slot-host.ts:77-80` · interface · ×0 files · ×0 uses

```ts
export interface HostFile
```

The contents of `host.json`, written once the host listens.

<a id="interface-HostLease"></a>

**`HostLease`** · `src/pool/pi-slot-host.ts:45-48` · interface · ×0 files · ×0 uses

```ts
export interface HostLease
```

<a id="interface-LaunchSubject"></a>

**`LaunchSubject`** · `src/pool/pi-slot-host.ts:288-293` · interface · ×0 files · ×0 uses

```ts
export interface LaunchSubject
```

Whom a launch works for, as its run facts name it; `agent` is its `<type>:<id>` handle.
