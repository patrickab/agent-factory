# `src/pi/reviewer-tool.ts`

Tools of the role children (reviewer, orchestrator, architect), picked per call from the agent's values.

Registers, through `registerVariants`, the reviewer's `submit_verdict` (terminating), `read_diff`, `factory` (its role's actions, e.g. waves.table) and (in a factory pi) `scout`, `feedback`, `notify_supervisor`; the orchestrator's `factory`, `scout`, `feedback`, `contract_write`, `map_read`, `ask_supervisor` and terminating `orchestration_done` (writes the wave's decisions fact, answers the wave's closing); the architect's `map_read`, `contract_write` and terminating `architect_done` (checks each named contract exists in the plan store). `childRole()` tells the role from the agent values. A resumed reviewer session has older tool results replaced by stub lines through Pi's `context` hook. `bash` is read-only guarded. The orchestrator is also told once per crossing of 40,000 output tokens since its last result via a `turn_end` hook; no stop.

Consumes:
- agent-values.ts values and env names
- wave/contracts.ts, wave/wave-store.ts (noteToSupervisor), wave/orchestrator.ts constants and OrchestrationClosing
- wave/wave-record.ts OwnerNoteSection
- base/decision-ask.ts DECISION_ASK_PARAMS, decisionAsk, renderDecisionAsk (the orchestrator's structured ask)
- plan/architect.ts ARCHITECT_DONE_TOOL
- task/reviewer.ts REVIEW_DIFF_ENV, readDiffText, STUB_PREFIX
- task/output-limits.ts outputSpan, callsTool (the span counting of the coder's limits)
- tool.ts registerFactoryTool (the factory tool, its schema from the assigned role)
- map-tools.ts, scout-tool.ts, feedback-tool.ts, factory-agent.ts registerVariants

Provides:
- NOTIFY_TOOL, ReviewerIds, registerReviewerTools
- ORCHESTRATOR_NOTICE_TOKENS, ORCHESTRATOR_NOTICE_TYPE, registerOutputNotice
- default extension function (role children's tools)

Invariants:
- A user's own pi registers only submit_verdict
- The factory tool is registered again at each session_start: a warm pi's next agent may have another role
- Writes in one tool block run in order (inBlockOrder) since a write may name a key written earlier in the block
- Values are read at each use: a warm pi serves the next agent
- Stubbed results use the same text each request to keep the cached prefix
- The orchestrator notice is told once per span and only when the turn made tool calls (a turn without any ends the agent)
- ask_supervisor refuses an ask decisionAsk rejects; it stores the note with text = the rendered ask (or the free question) and the structured ask beside it, by orchestrator, for the coder's task in a question turn
- orchestration_done's deviations, owner_changes, follow_ups and limits entries are {text, audience}; breaking stays plain strings (contract owner-notes)
- The closing's string lists hold every non-blank entry's text; owner_notes only the owner entries, ordered owner_changes (can_do), deviations (differs), limits (limits), follow_ups (open)
- An audience other than owner/internal is refused before the decisions are written, naming the field with a valid example

Facts:
- audience is a plain string in the schema so the tool's own refusal (with example) runs; a missing audience is refused by Pi's schema check, without an example

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/decision-ask.ts`](../base/decision-ask.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/factory-agent.ts`](factory-agent.ts.md)
- [`src/pi/feedback-tool.ts`](feedback-tool.ts.md)
- [`src/pi/map-tools.ts`](map-tools.ts.md)
- [`src/pi/read-only-bash.ts`](read-only-bash.ts.md)
- [`src/pi/scout-tool.ts`](scout-tool.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/task/output-limits.ts`](../task/output-limits.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/views/agent-view.ts`](../views/agent-view.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`NOTIFY_TOOL`](#interface-NOTIFY_TOOL) | constant | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:47` |
| [`ORCHESTRATOR_NOTICE_TOKENS`](#interface-ORCHESTRATOR_NOTICE_TOKENS) | constant | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:198` |
| [`ORCHESTRATOR_NOTICE_TYPE`](#interface-ORCHESTRATOR_NOTICE_TYPE) | constant | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:199` |
| [`ReviewerIds`](#interface-ReviewerIds) | interface | ×0 | ×0 | Whose reviewer this is: the wave, the task under review (null: none) and the plan store (null: none). | `src/pi/reviewer-tool.ts:50-54` |
| [`default`](#interface-default) | function | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:433-438` |
| [`registerOutputNotice`](#interface-registerOutputNotice) | function | ×0 | ×0 | Tells the orchestrator once per crossing, before its next model turn, to submit what it has or ask the supervisor. | `src/pi/reviewer-tool.ts:207-216` |
| [`registerReviewerTools`](#interface-registerReviewerTools) | function | ×0 | ×0 | `scout`, `feedback` and `notify_supervisor` of a wave's reviewer; none ends the review. | `src/pi/reviewer-tool.ts:294-317` |

<a id="interface-NOTIFY_TOOL"></a>

**`NOTIFY_TOOL`** · `src/pi/reviewer-tool.ts:47` · constant · ×0 files · ×0 uses

```ts
export const NOTIFY_TOOL
```

<a id="interface-ORCHESTRATOR_NOTICE_TOKENS"></a>

**`ORCHESTRATOR_NOTICE_TOKENS`** · `src/pi/reviewer-tool.ts:198` · constant · ×0 files · ×0 uses

```ts
export const ORCHESTRATOR_NOTICE_TOKENS
```

<a id="interface-ORCHESTRATOR_NOTICE_TYPE"></a>

**`ORCHESTRATOR_NOTICE_TYPE`** · `src/pi/reviewer-tool.ts:199` · constant · ×0 files · ×0 uses

```ts
export const ORCHESTRATOR_NOTICE_TYPE
```

<a id="interface-ReviewerIds"></a>

**`ReviewerIds`** · `src/pi/reviewer-tool.ts:50-54` · interface · ×0 files · ×0 uses

```ts
export interface ReviewerIds
```

Whose reviewer this is: the wave, the task under review (null: none) and the plan store (null: none).

<a id="interface-default"></a>

**`default`** · `src/pi/reviewer-tool.ts:433-438` · function · ×0 files · ×0 uses

```ts
export default function (pi: ExtensionAPI)
```

<a id="interface-registerOutputNotice"></a>

**`registerOutputNotice`** · `src/pi/reviewer-tool.ts:207-216` · function · ×0 files · ×0 uses

```ts
export function registerOutputNotice(pi: ExtensionAPI): void
```

Tells the orchestrator once per crossing, before its next model turn, to submit what it has or ask the supervisor.

<a id="interface-registerReviewerTools"></a>

**`registerReviewerTools`** · `src/pi/reviewer-tool.ts:294-317` · function · ×0 files · ×0 uses

```ts
export function registerReviewerTools(pi: ExtensionAPI, ids: ReviewerIds): void
```

`scout`, `feedback` and `notify_supervisor` of a wave's reviewer; none ends the review.
