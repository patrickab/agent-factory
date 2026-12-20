# `src/pi/feedback-tool.ts`

The `feedback` tool: an agent reports what cost runtime or context; stored in the plan's brainstorm.

Defines `feedback {kind, what, cost?, suggestion?}` once, without Pi (spec and `recordFeedback`), so a Pi agent's registration and a thread's tool in the agent tool table share one implementation. The entry goes to `storeFeedback` (a brainstorm `feedback` record from the plan record); on Pi it also stays in the result `details`, so without a plan it survives in the session. Refused when the context holds neither task nor wave.

Consumes:
- plan/feedback.ts storeFeedback
- answers.ts FEEDBACK_KINDS, FeedbackEntry
- tool.ts toolText, toolError

Provides:
- FEEDBACK_SPEC (name, label, description, snippet, schema) and FeedbackParams
- recordFeedback(params, role, whose): {text, isError, entry?}; Pi-free, used by agent-tools.ts
- registerFeedbackTool(pi, gate): the Pi tool, details = the stored entry
- FEEDBACK_TOOL, FeedbackContext, FeedbackToolGate

Invariants:
- No `terminate`, no wake of anyone
- `what` must not be blank; blank cost/suggestion become null
- A throw of the context or the store is a refusal naming the tool, never an exception

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/plan/feedback.ts`](../plan/feedback.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`registerFeedbackTool`](#interface-registerFeedbackTool) | function | ×2 | ×3 |  | `src/pi/feedback-tool.ts:64-72` |
| [`FEEDBACK_SPEC`](#interface-FEEDBACK_SPEC) | constant | ×1 | ×1 |  | `src/pi/feedback-tool.ts:38-45` |
| [`FeedbackContext`](#interface-FeedbackContext) | interface | ×1 | ×1 | Whose feedback it is: null when the session holds neither task nor wave; `task` null for a wave's own. | `src/pi/feedback-tool.ts:19-23` |
| [`FeedbackParams`](#interface-FeedbackParams) | type | ×1 | ×1 |  | `src/pi/feedback-tool.ts:36` |
| [`recordFeedback`](#interface-recordFeedback) | function | ×1 | ×2 | Stores `role`'s feedback for `whose`; `entry` is the stored entry, absent on a refusal. | `src/pi/feedback-tool.ts:48-62` |
| [`FEEDBACK_TOOL`](#interface-FEEDBACK_TOOL) | constant | ×0 | ×0 |  | `src/pi/feedback-tool.ts:16` |
| [`FeedbackToolGate`](#interface-FeedbackToolGate) | interface | ×0 | ×0 |  | `src/pi/feedback-tool.ts:25-28` |

<a id="interface-registerFeedbackTool"></a>

**`registerFeedbackTool`** · `src/pi/feedback-tool.ts:64-72` · function · ×2 files · ×3 uses

```ts
export function registerFeedbackTool(pi: ExtensionAPI, gate: FeedbackToolGate): void
```

<a id="interface-FEEDBACK_SPEC"></a>

**`FEEDBACK_SPEC`** · `src/pi/feedback-tool.ts:38-45` · constant · ×1 files · ×1 uses

```ts
export const FEEDBACK_SPEC
```

<a id="interface-FeedbackContext"></a>

**`FeedbackContext`** · `src/pi/feedback-tool.ts:19-23` · interface · ×1 files · ×1 uses

```ts
export interface FeedbackContext
```

Whose feedback it is: null when the session holds neither task nor wave; `task` null for a wave's own.

<a id="interface-FeedbackParams"></a>

**`FeedbackParams`** · `src/pi/feedback-tool.ts:36` · type · ×1 files · ×1 uses

```ts
export type FeedbackParams
```

<a id="interface-recordFeedback"></a>

**`recordFeedback`** · `src/pi/feedback-tool.ts:48-62` · function · ×1 files · ×2 uses

```ts
export async function recordFeedback(params: FeedbackParams, role: string, whose: () => Promise<FeedbackContext | null>): Promise<{ text: string; isError: boolean; entry?: FeedbackEntry }>
```

Stores `role`'s feedback for `whose`; `entry` is the stored entry, absent on a refusal.

<a id="interface-FEEDBACK_TOOL"></a>

**`FEEDBACK_TOOL`** · `src/pi/feedback-tool.ts:16` · constant · ×0 files · ×0 uses

```ts
export const FEEDBACK_TOOL
```

<a id="interface-FeedbackToolGate"></a>

**`FeedbackToolGate`** · `src/pi/feedback-tool.ts:25-28` · interface · ×0 files · ×0 uses

```ts
export interface FeedbackToolGate
```
