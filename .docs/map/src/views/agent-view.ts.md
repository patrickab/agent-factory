# `src/views/agent-view.ts`

What holds for every text an agent reads: `scrub` (no paths/homes/full uuids) and one-line errors with the way out.

`scrub` turns a home directory into `~`, any other absolute path into `<path>` and a uuid into its short id; with `keepPaths` (the `repos.*` answers) only the home goes. `agentError` renders an error as `code: message · next: way out`; `factoryToolError` does it for a failed tool call. Pure, no I/O.

Consumes:
- withoutPaths, errorText, FactoryError (base/util.ts)

Provides:
- scrub, agentError, factoryToolError

Invariants:
- Never a path, a home or a full uuid in an agent's text
- A non-FactoryError is code `failed`; an unknown code tells the agent to tell the user

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/cli.ts`](../cli.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/tool.ts`](../pi/tool.ts.md)
- [`src/views/cards.ts`](cards.ts.md)
- [`src/views/view-rows.ts`](view-rows.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`factoryToolError`](#interface-factoryToolError) | function | ×4 | ×5 | A failed tool call as the agent's one line; an error that is not a `FactoryError` is `failed`. | `src/views/agent-view.ts:52-55` |
| [`agentError`](#interface-agentError) | function | ×3 | ×3 | An error as one line: `code: message · next: the way out`. | `src/views/agent-view.ts:47-49` |
| [`scrub`](#interface-scrub) | function | ×2 | ×6 | A home directory as `~`, any other absolute path as `&lt;path>`, a uuid (task, wave, session) as its short id. With… | `src/views/agent-view.ts:18-21` |

<a id="interface-factoryToolError"></a>

**`factoryToolError`** · `src/views/agent-view.ts:52-55` · function · ×4 files · ×5 uses

```ts
export function factoryToolError(error: unknown): string
```

A failed tool call as the agent's one line; an error that is not a `FactoryError` is `failed`.

<a id="interface-agentError"></a>

**`agentError`** · `src/views/agent-view.ts:47-49` · function · ×3 files · ×3 uses

```ts
export function agentError(error: { code: string; message: string; detail?: { force?: boolean } }): string
```

An error as one line: `code: message · next: the way out`.

<a id="interface-scrub"></a>

**`scrub`** · `src/views/agent-view.ts:18-21` · function · ×2 files · ×6 uses

```ts
export function scrub(text: string, keepPaths = false): string
```

A home directory as `~`, any other absolute path as `<path>`, a uuid (task, wave, session) as its short id. With
`keepPaths` (the `repos.*` answers, whose repository paths are the handles an agent passes back) only the home goes.
