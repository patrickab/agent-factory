# `src/agents/role-child.ts`

Runs every read-only role child in a leased pi-slot, as a t3 thread or on Pi, restoring any edit.

withRoleSlot leases a slot, preferring the session's last one and pointing the session folder at it. runRoleChild asks agentEngine whether agents run on the engine. With it a run is a t3 thread of roles/<role>.role.md (harness-bridge runRole) on the tier's harness, resolved at thread start through harness-bridge's places (global place file, role file, the workspace repo's committed project place file), else an assignment of the slot host's warm pi. Rate-limit reruns, the detached-checkout check, the snapshot and put-back, the agent record, run facts and recorded context are the same on both paths. A thread run answers a typed handoff; when its turn ended its transcript is mapped to Pi events (thread-transcript.ts) and delivered to onEvent; nothing is written to a session file.

Consumes:
- agentEngine from src/base/engine.ts (engine only with engine.agents true); threadHarness from src/base/settings.ts
- loadRole, runRole (with its places input), EngineError, PlaceError, RoleError and engine types from harness-bridge; ToolServer and ToolGrant types from harness-bridge/tools
- transcriptItems, piMessages, piEvents from src/agents/thread-transcript.ts
- toolServerFor, revokeThread, threadRecordPath, TOOL_SERVER_NAME from src/agents/tool-server.ts
- compose, threadBriefing, factParts from src/agents/context-launcher.ts
- ROLES_DIR from src/agents/prompts.ts; ROLES, AGENT_ROLE_ENV from src/agents/agent-roles.ts
- startAgent, recordLaunch, isAssistantEnd, RATE_LIMIT_PATTERN from src/pool/pi-slot-host.ts; acquireSlot from src/pool/pi-slots.ts
- recordContext from agent-contexts.ts; recordAgentLaunch, sessionFile, sessionThread, recordSessionThread from agent-runs.ts; session-move helpers; git helpers
- $HOME at each thread start, for the global place file path

Provides:
- runRoleChild (roles reviewer, orchestrator, architect, scout, committer), withRoleSlot, composedPrompt, rateLimitError, RATE_LIMIT_RETRIES
- rateLimitWaitMs(retry), waitUnlessCancelled(ms, cancelled): the growing rate-limit wait, also used by thread coders' reruns (task/thread-task.ts)
- recordingToolServer(grant, record): the factory tool server for one thread start, issuing only the given grant, writing the thread record on grant bind, with revokeUnsettled for a failed start; also used by thread coders
- threadPlaces(): runRole's places input for a new factory thread ({ globalFile: $HOME/.config/agents/place.md }); also used by thread coders
- RoleLaunch (optional outputSchema: a thread turn's schema, else the role file's handoff), RoleRun (handoff: Json | null), RoleSlotRequest, ComposedPrompt

Invariants:
- A role child's slot is at a detached checkout (a branch checked out would read as the child's edit when a merge moves it)
- Every run appends its agent record and its launch fact before it starts, a rerun included
- The folder is restored with runCommand (not cancellable) so an edit is always put back, on both paths, also when a thread fails mid-turn
- A thread's workspace is the session folder (symlink) when it points at the slot, else the slot folder; never resolved
- Places are resolved only when a thread starts: a resumed turn sends to its thread as is, no config version is stored
- The run's harness, model and thinking win over every place; the project place file is read as committed on the repo's default branch, never the working tree
- The factory tool grant is always the role file's own: recordingToolServer ignores the tools a place requests
- The global place file is named from process.env.HOME at call time: harness-bridge's default and Bun's homedir() keep the start-up home, so tests' own homes would not hold otherwise
- The thread record is written before every thread turn: inside the grant's bind for a new thread, before send on a resume
- A new thread's tool grant is revoked when runRole throws and the grant was neither bound nor revoked (runRole revokes its own createSession failures)
- Scout, reviewer, architect and committer calls each start a new thread (resumed only by their own rate-limit reruns) and revoke it after; thread.json keeps it listed so its run stays readable; orchestrator threads are resumed
- No thread event is written to a session file: readers use agentSessionEntries
- A session counts as started (system prompt file kept) when it has a session file or a thread
- A thread's briefing (system parts not in its role file) is sent on its first turn only; a resumed turn sends the prompt alone
- A new thread runs on threadHarness(input.agent.tier)

State:
- <session dir>/thread.json via sessionThread/recordSessionThread (agent-runs.ts)
- <session dir>/system-prompt.md: written when a session starts, kept on resume

Facts:
- End mapping: completed -> settled, interrupted -> cancelled, failed -> failed with the message; an engine, tool-server, PlaceError or RoleError refusal at start, or an engine failure mid-turn -> failed
- A thread turn's events reach onEvent only once the turn ended; a cancel interrupts the turn

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-contexts.ts`](agent-contexts.ts.md)
- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/agents/prompts.ts`](prompts.ts.md)
- [`src/agents/thread-transcript.ts`](thread-transcript.ts.md)
- [`src/agents/tool-server.ts`](tool-server.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/engine.ts`](../base/engine.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/session-move.ts`](../base/session-move.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)

## Imported by

- [`src/agents/scout-runner.ts`](scout-runner.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/task/commit-writer.ts`](../task/commit-writer.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`composedPrompt`](#interface-composedPrompt) | constant | ×6 | ×6 |  | `src/agents/role-child.ts:222` |
| [`withRoleSlot`](#interface-withRoleSlot) | function | ×6 | ×6 | Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued. `run` gets the… | `src/agents/role-child.ts:173-187` |
| [`runRoleChild`](#interface-runRoleChild) | function | ×5 | ×6 | A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early. | `src/agents/role-child.ts:195-204` |
| [`ComposedPrompt`](#interface-ComposedPrompt) | type | ×4 | ×6 | A composed message and its volatile parts, to record with the launch. | `src/agents/role-child.ts:220` |
| [`rateLimitError`](#interface-rateLimitError) | function | ×3 | ×4 | The provider's rate-limit error that ended the child's run, null when its run did not end on one. | `src/agents/role-child.ts:118-124` |
| [`RoleRun`](#interface-RoleRun) | interface | ×2 | ×4 | A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).… | `src/agents/role-child.ts:144-151` |
| [`RATE_LIMIT_RETRIES`](#interface-RATE_LIMIT_RETRIES) | constant | ×1 | ×2 | Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all. | `src/agents/role-child.ts:60` |
| [`RoleLaunch`](#interface-RoleLaunch) | interface | ×1 | ×1 | A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change. | `src/agents/role-child.ts:83-115` |
| [`rateLimitWaitMs`](#interface-rateLimitWaitMs) | constant | ×1 | ×1 | The wait before the rerun after the `retry`-th rate limit (0 first); `FACTORY_RATE_LIMIT_WAIT_MS` sets the first. | `src/agents/role-child.ts:127` |
| [`recordingToolServer`](#interface-recordingToolServer) | function | ×1 | ×1 | The tool server's `factory` server for one thread start, writing the thread's record as its grant is bound, before the… | `src/agents/role-child.ts:438-463` |
| [`threadPlaces`](#interface-threadPlaces) | constant | ×1 | ×1 | The places a new factory thread resolves in: the global place file and the workspace's project place file. The global… | `src/agents/role-child.ts:80` |
| [`waitUnlessCancelled`](#interface-waitUnlessCancelled) | function | ×1 | ×1 | Sleeps `ms`, ending within a second once `cancelled()`; answers whether it slept to the end. | `src/agents/role-child.ts:130-137` |
| [`RoleSlotRequest`](#interface-RoleSlotRequest) | interface | ×0 | ×0 |  | `src/agents/role-child.ts:155-167` |

<a id="interface-composedPrompt"></a>

**`composedPrompt`** · `src/agents/role-child.ts:222` · constant · ×6 files · ×6 uses

```ts
export const composedPrompt
```

<a id="interface-withRoleSlot"></a>

**`withRoleSlot`** · `src/agents/role-child.ts:173-187` · function · ×6 files · ×6 uses

```ts
export async function withRoleSlot<T>(request: RoleSlotRequest, run: (slot: PiSlot, folder: string) => Promise<T>): Promise<T | null>
```

Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued.
`run` gets the folder its prompts name and read: the request's session folder, else the slot's.

<a id="interface-runRoleChild"></a>

**`runRoleChild`** · `src/agents/role-child.ts:195-204` · function · ×5 files · ×6 uses

```ts
export async function runRoleChild(role: ReadOnlyRole, input: RoleLaunch): Promise<RoleRun | null>
```

A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early.
- A run that ends on a rate limit runs again in the same session and slot after a growing wait; after
  `RATE_LIMIT_RETRIES` the last run is answered as it is
- Null: cancelled between runs

<a id="interface-ComposedPrompt"></a>

**`ComposedPrompt`** · `src/agents/role-child.ts:220` · type · ×4 files · ×6 uses

```ts
export type ComposedPrompt
```

A composed message and its volatile parts, to record with the launch.

<a id="interface-rateLimitError"></a>

**`rateLimitError`** · `src/agents/role-child.ts:118-124` · function · ×3 files · ×4 uses

```ts
export function rateLimitError(events: readonly PiEvent[]): string | null
```

The provider's rate-limit error that ended the child's run, null when its run did not end on one.

<a id="interface-RoleRun"></a>

**`RoleRun`** · `src/agents/role-child.ts:144-151` · interface · ×2 files · ×4 uses

```ts
export interface RoleRun
```

A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).
`isSystemPromptWritten`: the run (or a rate-limited run before it) wrote the system prompt file, so the child got it.
`handoff`: a thread turn's output, valid against its schema; null on Pi and for a turn that ended without one.

<a id="interface-RATE_LIMIT_RETRIES"></a>

**`RATE_LIMIT_RETRIES`** · `src/agents/role-child.ts:60` · constant · ×1 files · ×2 uses

```ts
export const RATE_LIMIT_RETRIES
```

Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all.

<a id="interface-RoleLaunch"></a>

**`RoleLaunch`** · `src/agents/role-child.ts:83-115` · interface · ×1 files · ×1 uses

```ts
export interface RoleLaunch
```

A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change.

<a id="interface-rateLimitWaitMs"></a>

**`rateLimitWaitMs`** · `src/agents/role-child.ts:127` · constant · ×1 files · ×1 uses

```ts
export const rateLimitWaitMs
```

The wait before the rerun after the `retry`-th rate limit (0 first); `FACTORY_RATE_LIMIT_WAIT_MS` sets the first.

<a id="interface-recordingToolServer"></a>

**`recordingToolServer`** · `src/agents/role-child.ts:438-463` · function · ×1 files · ×1 uses

```ts
export async function recordingToolServer(grant: { role: string; tools: readonly string[] }, record: ThreadRecord): Promise<{ server: ToolServer; revokeUnsettled(): Promise<void> }>
```

The tool server's `factory` server for one thread start, writing the thread's record as its grant is bound, before
the first run. It issues `grant` whatever the places asked of it: the factory's tools are its own.
`revokeUnsettled`: after a failed start, revokes the grant unless it was bound or revoked: the machine-wide tool
server would keep it for the life of its process (runRole revokes its own failures).

<a id="interface-threadPlaces"></a>

**`threadPlaces`** · `src/agents/role-child.ts:80` · constant · ×1 files · ×1 uses

```ts
export const threadPlaces
```

The places a new factory thread resolves in: the global place file and the workspace's project place file. The
global file is named from `$HOME` at each start, since harness-bridge's default and Bun's `homedir()` keep the home
the process started with: a test's own home then holds.

<a id="interface-waitUnlessCancelled"></a>

**`waitUnlessCancelled`** · `src/agents/role-child.ts:130-137` · function · ×1 files · ×1 uses

```ts
export async function waitUnlessCancelled(ms: number, cancelled: () => boolean): Promise<boolean>
```

Sleeps `ms`, ending within a second once `cancelled()`; answers whether it slept to the end.

<a id="interface-RoleSlotRequest"></a>

**`RoleSlotRequest`** · `src/agents/role-child.ts:155-167` · interface · ×0 files · ×0 uses

```ts
export interface RoleSlotRequest
```
