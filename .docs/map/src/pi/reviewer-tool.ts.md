# `src/pi/reviewer-tool.ts`

Pi tools of the role children (reviewer, orchestrator, architect) and the Pi-free effects of their turn-ending tools.

Registers, through `registerVariants`, each role child's tools: most are definitions of the agent tool table (agent-tools.ts) registered with its Pi adapter; `factory` is `registerFactoryTool`'s; the turn-ending `submit_verdict`, `orchestration_done` and `architect_done` are registered here. The orchestration and architect effects are exported functions (`recordOrchestration`, `recordArchitecture`) with their schemas, so a t3 thread's typed handoff runs the same effect without Pi; a verdict is checked by `parseVerdict` (task/reviewer.ts) on both paths. A resumed reviewer session has older tool results replaced by stub lines through Pi's `context` hook; the orchestrator is told once per crossing of 40,000 output tokens since its last result.

Consumes:
- agent-tools.ts table, registerAgentTool(s), notifySupervisorTool, ids, childRole, roleFeedbackContext
- wave/contracts.ts, wave/wave-store.ts findWave, wave/orchestrator.ts OrchestrationClosing
- task/reviewer.ts parseVerdict, STUB_PREFIX; task/output-limits.ts outputSpan, callsTool
- answers.ts UI_CHECK_RESULTS
- tool.ts registerFactoryTool; scout-tool.ts; feedback-tool.ts; factory-agent.ts registerVariants

Provides:
- recordOrchestration(params, {wave, plan}): Promise<OrchestrationClosing>; writes the wave contract's decisions fact
- recordArchitecture(store, params): Promise<{decisions, specifications}>; checks each named contract exists
- VERDICT_PARAMS (findings, optional ui_checks), ORCHESTRATION_DONE_PARAMS, ARCHITECT_DONE_PARAMS and their Static types
- registerReviewerTools(pi, ids), registerOutputNotice, ORCHESTRATOR_NOTICE_TOKENS/TYPE; re-exports NOTIFY_TOOL, ReviewerIds
- default extension function (role children's tools)

Invariants:
- A user's own pi registers only submit_verdict
- A factory pi's reviewer gets read_diff and browser at every review, so the resumed session's tools stay the same; browser refuses when the review runs no preview
- A malformed submit_verdict (bad finding, or a failed UI check without screenshot) is refused (isError) and does not end the turn
- A valid submit_verdict's details are its parameters unchanged: readReviewerOutput parses them like a thread's handoff
- VERDICT_PARAMS and the handoff schema of roles/reviewer.role.md stay identical
- The factory tool is registered again at each session_start: a warm pi's next agent may have another role
- contract_write and the done tools run in block order (inBlockOrder): a write may name a key written earlier in the block
- Stubbed results use the same text each request to keep the cached prefix
- The orchestrator notice is told once per span and only when the turn made tool calls
- Closing: string lists hold every non-blank entry's text; owner_notes only owner entries, ordered owner_changes (can_do), deviations (differs), limits (limits), follow_ups (open); breaking stays plain strings
- An audience other than owner/internal is refused before the decisions are written, naming the field with a valid example

Facts:
- audience is a plain string in the schema so the tool's own refusal (with example) runs

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/factory-agent.ts`](factory-agent.ts.md)
- [`src/pi/feedback-tool.ts`](feedback-tool.ts.md)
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

## Imported by

- [`src/plan/architect-runner.ts`](../plan/architect-runner.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`OrchestrationDoneParams`](#interface-OrchestrationDoneParams) | type | ×1 | ×1 |  | `src/pi/reviewer-tool.ts:89` |
| [`recordArchitecture`](#interface-recordArchitecture) | function | ×1 | ×1 | `architect_done`'s effect: checks the decisions and that the plan's store `store` holds every contract named. | `src/pi/reviewer-tool.ts:165-173` |
| [`recordOrchestration`](#interface-recordOrchestration) | function | ×1 | ×1 | `orchestration_done`'s effect: checks the closing and adds its decisions as a fact of the wave's own contract; answers… | `src/pi/reviewer-tool.ts:151-162` |
| [`ARCHITECT_DONE_PARAMS`](#interface-ARCHITECT_DONE_PARAMS) | constant | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:122-127` |
| [`ArchitectDoneParams`](#interface-ArchitectDoneParams) | type | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:128` |
| [`NOTIFY_TOOL`](agent-tools.ts.md#interface-NOTIFY_TOOL) | re-export | ×0 | ×0 | from src/pi/agent-tools.ts | `src/pi/reviewer-tool.ts:60` |
| [`ORCHESTRATION_DONE_PARAMS`](#interface-ORCHESTRATION_DONE_PARAMS) | constant | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:80-88` |
| [`ORCHESTRATOR_NOTICE_TOKENS`](#interface-ORCHESTRATOR_NOTICE_TOKENS) | constant | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:207` |
| [`ORCHESTRATOR_NOTICE_TYPE`](#interface-ORCHESTRATOR_NOTICE_TYPE) | constant | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:208` |
| [`ReviewerIds`](agent-tools.ts.md#interface-ReviewerIds) | re-export | ×0 | ×0 | from src/pi/agent-tools.ts | `src/pi/reviewer-tool.ts:60` |
| [`VERDICT_PARAMS`](#interface-VERDICT_PARAMS) | constant | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:106-119` |
| [`VerdictParams`](#interface-VerdictParams) | type | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:120` |
| [`default`](#interface-default) | function | ×0 | ×0 |  | `src/pi/reviewer-tool.ts:326-331` |
| [`registerOutputNotice`](#interface-registerOutputNotice) | function | ×0 | ×0 | Tells the orchestrator once per crossing, before its next model turn, to submit what it has or ask the supervisor. | `src/pi/reviewer-tool.ts:216-225` |
| [`registerReviewerTools`](#interface-registerReviewerTools) | function | ×0 | ×0 | `scout`, `feedback` and `notify_supervisor` of a wave's reviewer; none ends the review. | `src/pi/reviewer-tool.ts:262-269` |
| [`verdictFindings`](#interface-verdictFindings) | function | ×0 | ×0 | `submit_verdict`'s effect: the findings, parsed; throws `invalid` naming the first malformed one. | `src/pi/reviewer-tool.ts:141-145` |

<a id="interface-OrchestrationDoneParams"></a>

**`OrchestrationDoneParams`** · `src/pi/reviewer-tool.ts:89` · type · ×1 files · ×1 uses

```ts
export type OrchestrationDoneParams
```

<a id="interface-recordArchitecture"></a>

**`recordArchitecture`** · `src/pi/reviewer-tool.ts:165-173` · function · ×1 files · ×1 uses

```ts
export async function recordArchitecture(store: string, params: ArchitectDoneParams): Promise<{ decisions: WaveDecision[]; specifications: SpecificationContracts[] }>
```

`architect_done`'s effect: checks the decisions and that the plan's store `store` holds every contract named.

<a id="interface-recordOrchestration"></a>

**`recordOrchestration`** · `src/pi/reviewer-tool.ts:151-162` · function · ×1 files · ×1 uses

```ts
export async function recordOrchestration(params: OrchestrationDoneParams, ids: { wave: string; plan: string }): Promise<OrchestrationClosing>
```

`orchestration_done`'s effect: checks the closing and adds its decisions as a fact of the wave's own contract; answers
the closing. Throws `invalid` for a blank summary, an entry without a valid audience or an incomplete decision.

<a id="interface-ARCHITECT_DONE_PARAMS"></a>

**`ARCHITECT_DONE_PARAMS`** · `src/pi/reviewer-tool.ts:122-127` · constant · ×0 files · ×0 uses

```ts
export const ARCHITECT_DONE_PARAMS
```

<a id="interface-ArchitectDoneParams"></a>

**`ArchitectDoneParams`** · `src/pi/reviewer-tool.ts:128` · type · ×0 files · ×0 uses

```ts
export type ArchitectDoneParams
```

<a id="interface-NOTIFY_TOOL"></a>

**`NOTIFY_TOOL`** · `src/pi/reviewer-tool.ts:60` · re-export · ×0 files · ×0 uses

Defined in [`src/pi/agent-tools.ts`](agent-tools.ts.md#interface-NOTIFY_TOOL)

<a id="interface-ORCHESTRATION_DONE_PARAMS"></a>

**`ORCHESTRATION_DONE_PARAMS`** · `src/pi/reviewer-tool.ts:80-88` · constant · ×0 files · ×0 uses

```ts
export const ORCHESTRATION_DONE_PARAMS
```

<a id="interface-ORCHESTRATOR_NOTICE_TOKENS"></a>

**`ORCHESTRATOR_NOTICE_TOKENS`** · `src/pi/reviewer-tool.ts:207` · constant · ×0 files · ×0 uses

```ts
export const ORCHESTRATOR_NOTICE_TOKENS
```

<a id="interface-ORCHESTRATOR_NOTICE_TYPE"></a>

**`ORCHESTRATOR_NOTICE_TYPE`** · `src/pi/reviewer-tool.ts:208` · constant · ×0 files · ×0 uses

```ts
export const ORCHESTRATOR_NOTICE_TYPE
```

<a id="interface-ReviewerIds"></a>

**`ReviewerIds`** · `src/pi/reviewer-tool.ts:60` · re-export · ×0 files · ×0 uses

Defined in [`src/pi/agent-tools.ts`](agent-tools.ts.md#interface-ReviewerIds)

<a id="interface-VERDICT_PARAMS"></a>

**`VERDICT_PARAMS`** · `src/pi/reviewer-tool.ts:106-119` · constant · ×0 files · ×0 uses

```ts
export const VERDICT_PARAMS
```

<a id="interface-VerdictParams"></a>

**`VerdictParams`** · `src/pi/reviewer-tool.ts:120` · type · ×0 files · ×0 uses

```ts
export type VerdictParams
```

<a id="interface-default"></a>

**`default`** · `src/pi/reviewer-tool.ts:326-331` · function · ×0 files · ×0 uses

```ts
export default function (pi: ExtensionAPI)
```

<a id="interface-registerOutputNotice"></a>

**`registerOutputNotice`** · `src/pi/reviewer-tool.ts:216-225` · function · ×0 files · ×0 uses

```ts
export function registerOutputNotice(pi: ExtensionAPI): void
```

Tells the orchestrator once per crossing, before its next model turn, to submit what it has or ask the supervisor.

<a id="interface-registerReviewerTools"></a>

**`registerReviewerTools`** · `src/pi/reviewer-tool.ts:262-269` · function · ×0 files · ×0 uses

```ts
export function registerReviewerTools(pi: ExtensionAPI, ids: ReviewerIds): void
```

`scout`, `feedback` and `notify_supervisor` of a wave's reviewer; none ends the review.

<a id="interface-verdictFindings"></a>

**`verdictFindings`** · `src/pi/reviewer-tool.ts:141-145` · function · ×0 files · ×0 uses

```ts
export function verdictFindings(params: VerdictParams): Finding[]
```

`submit_verdict`'s effect: the findings, parsed; throws `invalid` naming the first malformed one.
