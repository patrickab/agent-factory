# `src/scenarios/scenario-kit.ts`

End-to-end scenario kit: real git, runners and pi plugin in a temp dir, with a fake OpenAI-compatible model server.

`scenario(name, script, body)` registers a bun test whose body gets a `Case` (dir, repo, origin, calls, notices, act, addRepo, git, until, wait). The model is a local `Bun.serve` that answers each request from the scenario's script (role `reviewer` when `submit_verdict` is offered, else coder); requests ending on a tool result ask `afterTool` or answer "done". The case sets HOME, PI_CODING_AGENT_DIR, git identity, FACTORY_PI_SLOTS=64, a fake memory-store root; afterwards it stops runners, pi-slot hosts and the server, restores env and removes the dir.

Consumes:
- callAction (src/core.ts)
- settings.ts registerRepo
- core-test-kit.ts helpers (git, removeHome, stopPiSlotHosts, until)
- startNotifier (pi/notifier.ts), listTasks, listWaves, stopRunners, stopWaveRunners
- the user's real `pi` binary found on PATH (not a shim, not node_modules/.bin)
- base/store-test-kit writeStore

Provides:
- scenario, Case, Script, Reply, ModelCall, Setup
- write/bash/verdict/writesNamed script helpers, events(), terminate()

Invariants:
- Waits end by a deadline of timeout minus CLEANUP_MARGIN_MS (15 s) so cleanup runs before the test timeout
- The real agent-worktree is never on PATH: worktrees are made with git
- Every repo's init commit holds a factory.yaml `settings` section mapping every tier to the fake model fake/m, and the repo is registered
- Wave runners stop before task runners during cleanup

Facts:
- Not covered by the import-tier check (scenarios are exempt)
- Default scenario timeout is 90 s

## Directory

- [`src/scenarios/`](../scenarios.md)

## Imports

- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store-test-kit.ts`](../base/store-test-kit.ts.md)
- [`src/core.ts`](../core.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/notifier.ts`](../pi/notifier.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`Case`](#interface-Case) | interface | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:41-57` |
| [`ModelCall`](#interface-ModelCall) | interface | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:29-35` |
| [`Reply`](#interface-Reply) | type | ×0 | ×0 | One assistant message: tool calls, or text that ends the turn. | `src/scenarios/scenario-kit.ts:38` |
| [`Role`](#interface-Role) | type | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:28` |
| [`Script`](#interface-Script) | type | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:39` |
| [`Setup`](#interface-Setup) | interface | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:146-155` |
| [`ToolCall`](#interface-ToolCall) | type | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:36` |
| [`bash`](#interface-bash) | constant | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:80` |
| [`events`](#interface-events) | constant | ×0 | ×0 | The events of `notices`: `&lt;task\|wave>:&lt;id>:&lt;event>`, each key without its count. | `src/scenarios/scenario-kit.ts:129` |
| [`scenario`](#interface-scenario) | function | ×0 | ×0 | A test that runs `body` in a case of its own with the model answering from `script`. Its waits end by its deadline,… | `src/scenarios/scenario-kit.ts:161-235` |
| [`terminate`](#interface-terminate) | function | ×0 | ×0 | SIGTERM to the live runners of the task or wave `id`, as a host shutting down sends it. | `src/scenarios/scenario-kit.ts:132-137` |
| [`verdict`](#interface-verdict) | constant | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:81-83` |
| [`write`](#interface-write) | constant | ×0 | ×0 |  | `src/scenarios/scenario-kit.ts:79` |
| [`writesNamed`](#interface-writesNamed) | constant | ×0 | ×0 | The coder writes the file its request names (`WRITE &lt;path>`); the reviewer approves. | `src/scenarios/scenario-kit.ts:86-90` |

<a id="interface-Case"></a>

**`Case`** · `src/scenarios/scenario-kit.ts:41-57` · interface · ×0 files · ×0 uses

```ts
export interface Case
```

<a id="interface-ModelCall"></a>

**`ModelCall`** · `src/scenarios/scenario-kit.ts:29-35` · interface · ×0 files · ×0 uses

```ts
export interface ModelCall
```

<a id="interface-Reply"></a>

**`Reply`** · `src/scenarios/scenario-kit.ts:38` · type · ×0 files · ×0 uses

```ts
export type Reply
```

One assistant message: tool calls, or text that ends the turn.

<a id="interface-Role"></a>

**`Role`** · `src/scenarios/scenario-kit.ts:28` · type · ×0 files · ×0 uses

```ts
export type Role
```

<a id="interface-Script"></a>

**`Script`** · `src/scenarios/scenario-kit.ts:39` · type · ×0 files · ×0 uses

```ts
export type Script
```

<a id="interface-Setup"></a>

**`Setup`** · `src/scenarios/scenario-kit.ts:146-155` · interface · ×0 files · ×0 uses

```ts
export interface Setup
```

<a id="interface-ToolCall"></a>

**`ToolCall`** · `src/scenarios/scenario-kit.ts:36` · type · ×0 files · ×0 uses

```ts
export type ToolCall
```

<a id="interface-bash"></a>

**`bash`** · `src/scenarios/scenario-kit.ts:80` · constant · ×0 files · ×0 uses

```ts
export const bash
```

<a id="interface-events"></a>

**`events`** · `src/scenarios/scenario-kit.ts:129` · constant · ×0 files · ×0 uses

```ts
export const events
```

The events of `notices`: `<task|wave>:<id>:<event>`, each key without its count.

<a id="interface-scenario"></a>

**`scenario`** · `src/scenarios/scenario-kit.ts:161-235` · function · ×0 files · ×0 uses

```ts
export function scenario(name: string, script: Script, body: (c: Case) => Promise<void>, setup: Setup = {}, timeoutMs = 90_000): void
```

A test that runs `body` in a case of its own with the model answering from `script`. Its waits end by its deadline,
`timeoutMs` less `CLEANUP_MARGIN_MS` after its start, so the cleanup runs before the test's timeout cuts it off.

<a id="interface-terminate"></a>

**`terminate`** · `src/scenarios/scenario-kit.ts:132-137` · function · ×0 files · ×0 uses

```ts
export async function terminate(id: string): Promise<void>
```

SIGTERM to the live runners of the task or wave `id`, as a host shutting down sends it.

<a id="interface-verdict"></a>

**`verdict`** · `src/scenarios/scenario-kit.ts:81-83` · constant · ×0 files · ×0 uses

```ts
export const verdict
```

<a id="interface-write"></a>

**`write`** · `src/scenarios/scenario-kit.ts:79` · constant · ×0 files · ×0 uses

```ts
export const write
```

<a id="interface-writesNamed"></a>

**`writesNamed`** · `src/scenarios/scenario-kit.ts:86-90` · constant · ×0 files · ×0 uses

```ts
export const writesNamed: Script
```

The coder writes the file its request names (`WRITE <path>`); the reviewer approves.
