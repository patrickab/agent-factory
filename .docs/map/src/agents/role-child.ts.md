# `src/agents/role-child.ts`

Runs every read-only role child in a leased pi-slot, as a t3 thread or on Pi, restoring any edit.

withRoleSlot leases a slot, preferring the session's last one and pointing the session folder at it. runRoleChild connects the engine. With an engine a run is a t3 thread of roles/<role>.role.md (harness-bridge runRole), else an assignment of the slot host's warm pi. Rate-limit reruns, the detached-checkout check, the snapshot and put-back, the agent record, run facts and recorded context are the same on both paths. A thread run answers a typed handoff, with Pi-shaped events and a Pi-shaped session file mapped from the engine transcript.

Consumes:
- connectEngine from src/base/engine.ts
- loadRole, runRole, EngineError and engine types from harness-bridge; ToolServer and ToolGrant types from harness-bridge/tools
- toolServerFor, revokeThread, threadRecordPath, TOOL_SERVER_NAME from src/agents/tool-server.ts
- compose, threadBriefing, factParts from src/agents/context-launcher.ts
- ROLES_DIR from src/agents/prompts.ts; ROLES, AGENT_ROLE_ENV from src/agents/agent-roles.ts
- startAgent, recordLaunch, isAssistantEnd, RATE_LIMIT_PATTERN from src/pool/pi-slot-host.ts; acquireSlot from src/pool/pi-slots.ts
- recordContext from agent-contexts.ts; recordAgentLaunch, sessionFile from agent-runs.ts; session-move helpers; git helpers

Provides:
- runRoleChild, withRoleSlot, composedPrompt, rateLimitError, RATE_LIMIT_RETRIES
- RoleLaunch (optional outputSchema: a thread turn's schema, else the role file's handoff), RoleRun (handoff: Json | null), RoleSlotRequest, ComposedPrompt

Invariants:
- A role child's slot is at a detached checkout (a branch checked out would read as the child's edit when a merge moves it)
- Every run appends its agent record and its launch fact before it starts, a rerun included
- The folder is restored with runCommand (not cancellable) so an edit is always put back, on both paths, also when a thread fails mid-turn
- A thread's workspace is the session folder (symlink) when it points at the slot, else the slot folder; never resolved
- The thread record is written before every thread run: inside the grant's bind for a new thread, before send on a resume
- A new thread's tool grant is revoked when runRole throws and the grant was neither bound nor revoked (runRole revokes its own createSession failures; the catch must not revoke twice, which would mask the engine's error)
- Scout, reviewer and architect threads are revoked and dropped from thread.json after runRoleChild's last run; only orchestrator threads stay for resume
- A thread's briefing (system parts not in its role file) is sent on its first turn only; a resumed turn sends the prompt alone

State:
- <session dir>/thread.json: factory session id -> engine session id
- <session dir>/<time>_<session id>.jsonl: Pi-shaped session file a thread run appends to
- <session dir>/system-prompt.md: written when a session starts, kept on resume

Facts:
- On a thread, onEvent gets the turn's events only after the turn ended (not live); a cancel still interrupts the turn at once via engine.interrupt
- Thread events: message_end per user/assistant/toolResult message, tool_execution_end (bare tool name, mcp__factory__ stripped) before a tool result; the turn usage sits on the first assistant message of a completed turn only (the engine gives none otherwise)
- A failed thread turn adds an assistant message with stopReason error and errorMessage, so rateLimitError and provider-event recording work as on Pi
- End mapping: completed -> settled, interrupted -> cancelled, failed -> failed with the message; an engine or tool-server refusal at start or mid-turn -> failed

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-contexts.ts`](agent-contexts.ts.md)
- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/agents/prompts.ts`](prompts.ts.md)
- [`src/agents/tool-server.ts`](tool-server.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/engine.ts`](../base/engine.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/session-move.ts`](../base/session-move.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)

## Imported by

- [`src/agents/scout-runner.ts`](scout-runner.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ComposedPrompt`](#interface-ComposedPrompt) | type | ×4 | ×6 | A composed message and its volatile parts, to record with the launch. | `src/agents/role-child.ts:204` |
| [`composedPrompt`](#interface-composedPrompt) | constant | ×4 | ×4 |  | `src/agents/role-child.ts:206` |
| [`runRoleChild`](#interface-runRoleChild) | function | ×4 | ×5 | A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early. | `src/agents/role-child.ts:181-188` |
| [`withRoleSlot`](#interface-withRoleSlot) | function | ×4 | ×4 | Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued. `run` gets the… | `src/agents/role-child.ts:159-173` |
| [`RoleLaunch`](#interface-RoleLaunch) | interface | ×1 | ×1 | A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change. | `src/agents/role-child.ts:72-104` |
| [`RoleRun`](#interface-RoleRun) | interface | ×1 | ×2 | A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).… | `src/agents/role-child.ts:130-137` |
| [`rateLimitError`](#interface-rateLimitError) | function | ×1 | ×2 | The provider's rate-limit error that ended the child's run, null when its run did not end on one. | `src/agents/role-child.ts:107-113` |
| [`RATE_LIMIT_RETRIES`](#interface-RATE_LIMIT_RETRIES) | constant | ×0 | ×0 | Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all. | `src/agents/role-child.ts:50` |
| [`RoleSlotRequest`](#interface-RoleSlotRequest) | interface | ×0 | ×0 |  | `src/agents/role-child.ts:141-153` |

<a id="interface-ComposedPrompt"></a>

**`ComposedPrompt`** · `src/agents/role-child.ts:204` · type · ×4 files · ×6 uses

```ts
export type ComposedPrompt
```

A composed message and its volatile parts, to record with the launch.

<a id="interface-composedPrompt"></a>

**`composedPrompt`** · `src/agents/role-child.ts:206` · constant · ×4 files · ×4 uses

```ts
export const composedPrompt
```

<a id="interface-runRoleChild"></a>

**`runRoleChild`** · `src/agents/role-child.ts:181-188` · function · ×4 files · ×5 uses

```ts
export async function runRoleChild(role: ReadOnlyRole, input: RoleLaunch): Promise<RoleRun | null>
```

A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early.
- A run that ends on a rate limit runs again in the same session and slot after a growing wait; after
  `RATE_LIMIT_RETRIES` the last run is answered as it is
- Null: cancelled between runs

<a id="interface-withRoleSlot"></a>

**`withRoleSlot`** · `src/agents/role-child.ts:159-173` · function · ×4 files · ×4 uses

```ts
export async function withRoleSlot<T>(request: RoleSlotRequest, run: (slot: PiSlot, folder: string) => Promise<T>): Promise<T | null>
```

Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued.
`run` gets the folder its prompts name and read: the request's session folder, else the slot's.

<a id="interface-RoleLaunch"></a>

**`RoleLaunch`** · `src/agents/role-child.ts:72-104` · interface · ×1 files · ×1 uses

```ts
export interface RoleLaunch
```

A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change.

<a id="interface-RoleRun"></a>

**`RoleRun`** · `src/agents/role-child.ts:130-137` · interface · ×1 files · ×2 uses

```ts
export interface RoleRun
```

A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).
`isSystemPromptWritten`: the run (or a rate-limited run before it) wrote the system prompt file, so the child got it.
`handoff`: a thread turn's output, valid against its schema; null on Pi and for a turn that ended without one.

<a id="interface-rateLimitError"></a>

**`rateLimitError`** · `src/agents/role-child.ts:107-113` · function · ×1 files · ×2 uses

```ts
export function rateLimitError(events: readonly PiEvent[]): string | null
```

The provider's rate-limit error that ended the child's run, null when its run did not end on one.

<a id="interface-RATE_LIMIT_RETRIES"></a>

**`RATE_LIMIT_RETRIES`** · `src/agents/role-child.ts:50` · constant · ×0 files · ×0 uses

```ts
export const RATE_LIMIT_RETRIES
```

Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all.

<a id="interface-RoleSlotRequest"></a>

**`RoleSlotRequest`** · `src/agents/role-child.ts:141-153` · interface · ×0 files · ×0 uses

```ts
export interface RoleSlotRequest
```
