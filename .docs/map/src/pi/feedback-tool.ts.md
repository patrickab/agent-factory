# `src/pi/feedback-tool.ts`

The `feedback` tool: an agent reports what cost runtime or context; stored in the plan's brainstorm.

Registers `feedback {kind, what, cost?, suggestion?}`. It returns at once and never ends the turn. A gate supplies the role and the task/wave/plan context; the entry goes to `storeFeedback` (a brainstorm `feedback` record from the plan record) and also stays in the result `details`, so without a plan it survives in the session. Refused when the session holds neither task nor wave.

Consumes:
- plan/feedback.ts storeFeedback
- answers.ts FEEDBACK_KINDS, FeedbackEntry
- tool.ts toolText, toolError

Provides:
- FEEDBACK_TOOL, FeedbackContext, FeedbackToolGate
- registerFeedbackTool(pi, gate)

Invariants:
- No `terminate`, no wake of anyone
- `what` must not be blank; blank cost/suggestion become null

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/plan/feedback.ts`](../plan/feedback.ts.md)

## Imported by

- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`registerFeedbackTool`](#interface-registerFeedbackTool) | function | ×2 | ×3 |  | `src/pi/feedback-tool.ts:36-60` |
| [`FEEDBACK_TOOL`](#interface-FEEDBACK_TOOL) | constant | ×0 | ×0 |  | `src/pi/feedback-tool.ts:15` |
| [`FeedbackContext`](#interface-FeedbackContext) | interface | ×0 | ×0 | Whose feedback it is: null when the session holds neither task nor wave; `task` null for a wave's own. | `src/pi/feedback-tool.ts:18-22` |
| [`FeedbackToolGate`](#interface-FeedbackToolGate) | interface | ×0 | ×0 |  | `src/pi/feedback-tool.ts:24-27` |

<a id="interface-registerFeedbackTool"></a>

**`registerFeedbackTool`** · `src/pi/feedback-tool.ts:36-60` · function · ×2 files · ×3 uses

```ts
export function registerFeedbackTool(pi: ExtensionAPI, gate: FeedbackToolGate): void
```

<a id="interface-FEEDBACK_TOOL"></a>

**`FEEDBACK_TOOL`** · `src/pi/feedback-tool.ts:15` · constant · ×0 files · ×0 uses

```ts
export const FEEDBACK_TOOL
```

<a id="interface-FeedbackContext"></a>

**`FeedbackContext`** · `src/pi/feedback-tool.ts:18-22` · interface · ×0 files · ×0 uses

```ts
export interface FeedbackContext
```

Whose feedback it is: null when the session holds neither task nor wave; `task` null for a wave's own.

<a id="interface-FeedbackToolGate"></a>

**`FeedbackToolGate`** · `src/pi/feedback-tool.ts:24-27` · interface · ×0 files · ×0 uses

```ts
export interface FeedbackToolGate
```
