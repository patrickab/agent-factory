# `src/agents/role-child.ts`

Runs every read-only role child (reviewer, orchestrator, architect, scout) in a leased pi-slot, restoring any edit.

withRoleSlot leases a slot (preferring the session's last slot, pointing the session's cwd at it with moveSession, linking the request's cross-repository dependencies into its `.deps`) and releases it whatever happens. runRoleChild reruns a run that ended on a provider rate limit up to 5 times with doubling waits from 60 s (FACTORY_RATE_LIMIT_WAIT_MS overrides), ending early on cancel. runRoleChildOnce requires a detached checkout, composes the context, writes system-prompt.md once per session (kept on resume for the prompt cache), records the launch context, the agent record and the run facts, snapshots HEAD and tree, runs the assignment in the slot's host, then diffs: any change is reset and reported in `edited`, voiding the run.

Consumes:
- compose, factParts from src/agents/context-launcher.ts
- recordContext, contextPart from src/agents/agent-contexts.ts
- recordAgentLaunch, sessionFile from src/agents/agent-runs.ts
- ROLES (planValue) from src/agents/agent-roles.ts
- startAgent, recordLaunch, isAssistantEnd, RATE_LIMIT_PATTERN from src/pool/pi-slot-host.ts
- acquireSlot from src/pool/pi-slots.ts; SlotCheckout, SlotDependencies from src/pool/pi-slots-folder.ts
- git, snapshotTree, nulList from src/base/git.ts
- lastSlotDir, moveSession, sessionFolder from src/base/session-move.ts

Provides:
- runRoleChild, withRoleSlot, composedPrompt, rateLimitError
- RoleLaunch, RoleRun, RoleSlotRequest (optional `dependencies`: the slot folder's .deps links, absent = none), ComposedPrompt, RATE_LIMIT_RETRIES

Invariants:
- A role child's slot is at a detached checkout (a branch checked out would read as the child's edit when a merge moves it)
- Every run appends its agent record and its launch fact before it starts, a rerun included
- The folder is restored with runCommand (not cancellable) so an edit is always put back
- Run facts: RoleLaunch.facts when given (only the scout runner gives it), used whole; else wave is the caller's id for a wave caller (null otherwise) and plan is the value the role's planValue names
- The slot wait goes with the first run in a lease only: withRoleSlot keeps it in a WeakMap by the slot object, the first run takes it

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-contexts.ts`](agent-contexts.ts.md)
- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/answers.ts`](../answers.ts.md)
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
| [`ComposedPrompt`](#interface-ComposedPrompt) | type | ×4 | ×6 | A composed message and its volatile parts, to record with the launch. | `src/agents/role-child.ts:161` |
| [`composedPrompt`](#interface-composedPrompt) | constant | ×4 | ×4 |  | `src/agents/role-child.ts:163` |
| [`runRoleChild`](#interface-runRoleChild) | function | ×4 | ×5 | A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early. | `src/agents/role-child.ts:147-158` |
| [`withRoleSlot`](#interface-withRoleSlot) | function | ×4 | ×4 | Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued. `run` gets the… | `src/agents/role-child.ts:125-139` |
| [`RoleLaunch`](#interface-RoleLaunch) | interface | ×1 | ×1 | A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change. | `src/agents/role-child.ts:44-74` |
| [`RoleRun`](#interface-RoleRun) | interface | ×1 | ×1 | A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).… | `src/agents/role-child.ts:99-105` |
| [`rateLimitError`](#interface-rateLimitError) | function | ×1 | ×2 | The provider's rate-limit error that ended the child's run, null when its run did not end on one. | `src/agents/role-child.ts:77-83` |
| [`RATE_LIMIT_RETRIES`](#interface-RATE_LIMIT_RETRIES) | constant | ×0 | ×0 | Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all. | `src/agents/role-child.ts:33` |
| [`RoleSlotRequest`](#interface-RoleSlotRequest) | interface | ×0 | ×0 |  | `src/agents/role-child.ts:107-119` |

<a id="interface-ComposedPrompt"></a>

**`ComposedPrompt`** · `src/agents/role-child.ts:161` · type · ×4 files · ×6 uses

```ts
export type ComposedPrompt
```

A composed message and its volatile parts, to record with the launch.

<a id="interface-composedPrompt"></a>

**`composedPrompt`** · `src/agents/role-child.ts:163` · constant · ×4 files · ×4 uses

```ts
export const composedPrompt
```

<a id="interface-runRoleChild"></a>

**`runRoleChild`** · `src/agents/role-child.ts:147-158` · function · ×4 files · ×5 uses

```ts
export async function runRoleChild(role: "reviewer" | "orchestrator" | "architect" | "scout", input: RoleLaunch): Promise<RoleRun | null>
```

A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early.
- A run that ends on a rate limit runs again in the same session and slot after a growing wait; after
  `RATE_LIMIT_RETRIES` the last run is answered as it is
- Null: cancelled between runs

<a id="interface-withRoleSlot"></a>

**`withRoleSlot`** · `src/agents/role-child.ts:125-139` · function · ×4 files · ×4 uses

```ts
export async function withRoleSlot<T>(request: RoleSlotRequest, run: (slot: PiSlot, folder: string) => Promise<T>): Promise<T | null>
```

Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued.
`run` gets the folder its prompts name and read: the request's session folder, else the slot's.

<a id="interface-RoleLaunch"></a>

**`RoleLaunch`** · `src/agents/role-child.ts:44-74` · interface · ×1 files · ×1 uses

```ts
export interface RoleLaunch
```

A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change.

<a id="interface-RoleRun"></a>

**`RoleRun`** · `src/agents/role-child.ts:99-105` · interface · ×1 files · ×1 uses

```ts
export interface RoleRun
```

A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).
`isSystemPromptWritten`: the run (or a rate-limited run before it) wrote the system prompt file, so the child got it.

<a id="interface-rateLimitError"></a>

**`rateLimitError`** · `src/agents/role-child.ts:77-83` · function · ×1 files · ×2 uses

```ts
export function rateLimitError(events: readonly PiEvent[]): string | null
```

The provider's rate-limit error that ended the child's run, null when its run did not end on one.

<a id="interface-RATE_LIMIT_RETRIES"></a>

**`RATE_LIMIT_RETRIES`** · `src/agents/role-child.ts:33` · constant · ×0 files · ×0 uses

```ts
export const RATE_LIMIT_RETRIES
```

Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all.

<a id="interface-RoleSlotRequest"></a>

**`RoleSlotRequest`** · `src/agents/role-child.ts:107-119` · interface · ×0 files · ×0 uses

```ts
export interface RoleSlotRequest
```
