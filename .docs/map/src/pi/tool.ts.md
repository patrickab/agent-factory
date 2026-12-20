# `src/pi/tool.ts`

The `factory` tool in Pi and `factoryCall`: every action runs in a CLI child of the checkout on disk.

Runs each call as `bun <checkout>/src/cli.ts <action> - --tool|--call|--view` with params on stdin and a JSON answer on stdout, so a loaded session needs no reload after the factory updates. `registerFactoryTool` reads the tool spec (`--tool-spec`) for the caller's role at registration and executes calls (scout starts go through the scout tracker in non-task sessions). `factoryCall` is the plugin's own `--call` path (no role check, no view). Also `toolText`/`toolError`, `toolRole`, `isTaskSession`, `factoryView`, `cliJsonSync`.

Consumes:
- src/cli.ts via bun child
- agent-values.ts agentChildEnv, agentValue
- agents/agent-roles.ts AGENT_ROLE_ENV, ToolRole
- views/agent-view.ts agentError, factoryToolError
- cards-tui.ts factoryToolRenderers

Provides:
- toolText, toolError, toolFailureLine
- callFactoryToolChild, factoryView, cliJsonSync, factoryCall
- isTaskSession, toolRole, registerFactoryTool, FactoryToolCall
- FACTORY_TOOL_NAME (the tool's name)

Invariants:
- No module under src/pi/ runs an action in process
- Sequential execution; every failure is an isError result without details
- A call passes the session's id as origin (PI_SESSION_ID); factoryCall without origin must not inherit this session's id
- Role: assigned (agent value) first, else coder when the session holds a task, else supervisor

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/core.ts`](../core.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/cards-tui.ts`](cards-tui.ts.md)
- [`src/pi/scout-tool.ts`](scout-tool.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/views/agent-view.ts`](../views/agent-view.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/defaults-command.ts`](defaults-command.ts.md)
- [`src/pi/factory-agent.ts`](factory-agent.ts.md)
- [`src/pi/feedback-tool.ts`](feedback-tool.ts.md)
- [`src/pi/index.ts`](index.ts.md)
- [`src/pi/map-tools.ts`](map-tools.ts.md)
- [`src/pi/notifier.ts`](notifier.ts.md)
- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/scout-tool.ts`](scout-tool.ts.md)
- [`src/pi/task-detail-tui.ts`](task-detail-tui.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`toolError`](#interface-toolError) | constant | ×7 | ×15 |  | `src/pi/tool.ts:28` |
| [`toolText`](#interface-toolText) | constant | ×6 | ×17 | A Pi tool's text result, and its error form. | `src/pi/tool.ts:27` |
| [`factoryCall`](#interface-factoryCall) | function | ×4 | ×13 | Runs one core action in the checkout's CLI (`--call`); throws the core's `FactoryError`. | `src/pi/tool.ts:103-110` |
| [`FACTORY_TOOL_NAME`](#interface-FACTORY_TOOL_NAME) | constant | ×2 | ×4 |  | `src/pi/tool.ts:30` |
| [`callFactoryToolChild`](#interface-callFactoryToolChild) | function | ×2 | ×2 | Runs one factory tool call (`{action, ...}`) in the checkout's CLI; throws a `ToolCallFailure`. | `src/pi/tool.ts:76-82` |
| [`cliJsonSync`](#interface-cliJsonSync) | function | ×2 | ×2 | Runs the checkout's CLI with `args` once and answers the JSON it prints: the registration-time reads of the actions'… | `src/pi/tool.ts:92-98` |
| [`registerFactoryTool`](#interface-registerFactoryTool) | function | ×2 | ×8 | `view`: the session's card switch (`registerCardRenderers`), shared with the notices. `exposure`: a supervisor session… | `src/pi/tool.ts:128-168` |
| [`toolFailureLine`](#interface-toolFailureLine) | constant | ×2 | ×3 | The agent's line for a failure of a factory tool call. | `src/pi/tool.ts:39` |
| [`factoryView`](#interface-factoryView) | function | ×1 | ×1 | The card and the agent's text of `action`'s `result`, rendered by the checkout's CLI (`--view`); throws a… | `src/pi/tool.ts:85-89` |
| [`isTaskSession`](#interface-isTaskSession) | function | ×1 | ×2 | Whether the tool runs in a factory task's session: Pi started by the runner, or a session branch holding a… | `src/pi/tool.ts:113-117` |
| [`FactoryToolCall`](#interface-FactoryToolCall) | type | ×0 | ×0 |  | `src/pi/tool.ts:43` |
| [`toolRole`](#interface-toolRole) | function | ×0 | ×0 | The caller's role: the assigned one in a factory pi, else coder in a session holding a task, else the supervisor. | `src/pi/tool.ts:120-124` |

<a id="interface-toolError"></a>

**`toolError`** · `src/pi/tool.ts:28` · constant · ×7 files · ×15 uses

```ts
export const toolError
```

<a id="interface-toolText"></a>

**`toolText`** · `src/pi/tool.ts:27` · constant · ×6 files · ×17 uses

```ts
export const toolText
```

A Pi tool's text result, and its error form.

<a id="interface-factoryCall"></a>

**`factoryCall`** · `src/pi/tool.ts:103-110` · function · ×4 files · ×13 uses

```ts
export async function factoryCall<N extends ActionName>(action: N, params: Record<string, unknown>, options: { cwd: string; origin?: string; signal?: AbortSignal }): Promise<ActionResult<N>>
```

Runs one core action in the checkout's CLI (`--call`); throws the core's `FactoryError`.

<a id="interface-FACTORY_TOOL_NAME"></a>

**`FACTORY_TOOL_NAME`** · `src/pi/tool.ts:30` · constant · ×2 files · ×4 uses

```ts
export const FACTORY_TOOL_NAME
```

<a id="interface-callFactoryToolChild"></a>

**`callFactoryToolChild`** · `src/pi/tool.ts:76-82` · function · ×2 files · ×2 uses

```ts
export async function callFactoryToolChild(call: FactoryToolCall): Promise<{ text: string; result: unknown; card: FactoryCard }>
```

Runs one factory tool call (`{action, ...}`) in the checkout's CLI; throws a `ToolCallFailure`.

<a id="interface-cliJsonSync"></a>

**`cliJsonSync`** · `src/pi/tool.ts:92-98` · function · ×2 files · ×2 uses

```ts
export function cliJsonSync<Answer extends object>(args: string[], env: Record<string, string | undefined>): Answer
```

Runs the checkout's CLI with `args` once and answers the JSON it prints: the registration-time reads of the actions' specs.

<a id="interface-registerFactoryTool"></a>

**`registerFactoryTool`** · `src/pi/tool.ts:128-168` · function · ×2 files · ×8 uses

```ts
export function registerFactoryTool(
  pi: ExtensionAPI,
  scouts?: ScoutTracker,
  view: CardSwitch = { agentText: false },
  exposure: ToolExposure = "direct",
): void
```

`view`: the session's card switch (`registerCardRenderers`), shared with the notices.
`exposure`: a supervisor session passes `hidden` until the user asks for the factory; re-register to change.

<a id="interface-toolFailureLine"></a>

**`toolFailureLine`** · `src/pi/tool.ts:39` · constant · ×2 files · ×3 uses

```ts
export const toolFailureLine
```

The agent's line for a failure of a factory tool call.

<a id="interface-factoryView"></a>

**`factoryView`** · `src/pi/tool.ts:85-89` · function · ×1 files · ×1 uses

```ts
export async function factoryView(action: string, params: unknown, result: unknown, cwd: string): Promise<{ card: FactoryCard; text: string }>
```

The card and the agent's text of `action`'s `result`, rendered by the checkout's CLI (`--view`); throws a `ToolCallFailure`.

<a id="interface-isTaskSession"></a>

**`isTaskSession`** · `src/pi/tool.ts:113-117` · function · ×1 files · ×2 uses

```ts
export function isTaskSession(branch: Iterable<{ type: string }>): boolean
```

Whether the tool runs in a factory task's session: Pi started by the runner, or a session branch holding a `factory-task` entry.

<a id="interface-FactoryToolCall"></a>

**`FactoryToolCall`** · `src/pi/tool.ts:43` · type · ×0 files · ×0 uses

```ts
export type FactoryToolCall
```

<a id="interface-toolRole"></a>

**`toolRole`** · `src/pi/tool.ts:120-124` · function · ×0 files · ×0 uses

```ts
export function toolRole(branch: Iterable<{ type: string }>): ToolRole
```

The caller's role: the assigned one in a factory pi, else coder in a session holding a task, else the supervisor.
