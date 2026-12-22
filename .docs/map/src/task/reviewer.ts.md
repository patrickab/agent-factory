# `src/task/reviewer.ts`

The reviewer child: shows the diff via read_diff, reads its verdict (Pi tool call or thread handoff) into a ReviewerRun.

`runReviewer` writes the diff file behind `read_diff`, runs the reviewer as a read-only role child (`agents/role-child.ts`) and reads its verdict with `parseVerdict`: a t3 thread's handoff (the `submit_verdict` parameters, schema in `roles/reviewer.role.md`), else the details of the last valid `submit_verdict` call. A verdict holds findings and optionally the UI checks run in the preview. A Pi run that ends cleanly without a verdict gets one follow-up in the same session. Also the patch text the reviewer gets (`reviewPatch` with a truncation marker naming what was left out), `readDiffText`, and `gatesSection` listing gates the state already passed.

Consumes:
- runRoleChild/rateLimitError, RoleRun.handoff (agents/role-child.ts)
- agentEngine (base/engine.ts): whether the reviewer runs as a thread (no follow-up then)
- TaskDiff (base/git.ts), GateData/ReviewStatus (task/state.ts)
- Finding, UiCheck, UI_CHECK_RESULTS (answers.ts)
- sessionFile (agents/agent-runs.ts)

Provides:
- runReviewer, ReviewerRun (findings and uiChecks, both empty unless status ok), ReviewerLaunch, ReviewerOutput
- parseVerdict: a verdict object (findings, optional ui_checks) or the reason it is malformed; parseFindings
- reviewPatch, readDiffText, readReviewerOutput, lastReviewerWrite, gatesSection
- verdictEnding: how the prompt tells the reviewer to finish (thread handoff or verdict tool)
- VERDICT_TOOL, REVIEW_DIFF_ENV, STUB_PREFIX

Invariants:
- No time limit: it runs until it answers or is cancelled
- A reviewer that edited its worktree has its verdict void (status `failed`); the edit is put back
- A cancelled or failed run never yields a verdict even with a verdict call in the stream or a handoff
- A thread gets no follow-up: it is revoked after its run, and a handoff missing the schema already failed the turn (status `failed`)
- A failed UI check without a non-blank screenshot makes the whole verdict invalid: a handoff with it gives status `malformed`
- UI checks never decide approval; a screenshot is kept only on a failed check
- Usage is summed from the run's assistant message_end events on both paths
- A finding claiming `unchanged` for a file in the change is downgraded to minor
- The changed-file list survives any patch cut (capped at 500 paths); patch cut at 200000 chars

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/engine.ts`](../base/engine.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/task/state.ts`](state.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/task/commit-writer.ts`](commit-writer.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`REVIEW_DIFF_ENV`](#interface-REVIEW_DIFF_ENV) | constant | ×2 | ×2 |  | `src/task/reviewer.ts:25` |
| [`ReviewerRun`](#interface-ReviewerRun) | interface | ×2 | ×3 |  | `src/task/reviewer.ts:203-217` |
| [`STUB_PREFIX`](#interface-STUB_PREFIX) | constant | ×2 | ×3 | How an earlier review's tool result reaches the reviewer's model (`pi/reviewer-tool.ts`). | `src/task/reviewer.ts:27` |
| [`runReviewer`](#interface-runReviewer) | function | ×2 | ×2 | One run of a reviewer child: the diff behind `read_diff`, the verdict read from its events. | `src/task/reviewer.ts:230-260` |
| [`verdictEnding`](#interface-verdictEnding) | function | ×2 | ×3 | How the reviewer finishes: on a t3 thread with its handoff, on Pi with the verdict tool. | `src/task/reviewer.ts:192-194` |
| [`gatesSection`](#interface-gatesSection) | function | ×1 | ×2 | The prompt lines on the gates the reviewed state passed (each step's command, time and output tail, which names a test… | `src/task/reviewer.ts:287-292` |
| [`lastReviewerWrite`](#interface-lastReviewerWrite) | function | ×1 | ×1 | When a reviewer last wrote a session file in `dir` (epoch ms), null before any. | `src/task/reviewer.ts:197-201` |
| [`parseVerdict`](#interface-parseVerdict) | function | ×1 | ×1 | A verdict in `submit_verdict`'s parameters (a thread's handoff has the same), or a string that says what is wrong with… | `src/task/reviewer.ts:152-159` |
| [`readDiffText`](#interface-readDiffText) | function | ×1 | ×1 | `read_diff`'s text of the diff file `json` (`{paths, patch}`): all of it, or only `paths` when given. | `src/task/reviewer.ts:90-101` |
| [`reviewPatch`](#interface-reviewPatch) | function | ×1 | ×1 | The patch as the reviewer gets it: every changed path first, then the patch cut at `maxChars`. | `src/task/reviewer.ts:38-44` |
| [`ReviewerLaunch`](#interface-ReviewerLaunch) | interface | ×0 | ×0 |  | `src/task/reviewer.ts:219-227` |
| [`ReviewerOutput`](#interface-ReviewerOutput) | interface | ×0 | ×0 |  | `src/task/reviewer.ts:161-167` |
| [`VERDICT_TOOL`](#interface-VERDICT_TOOL) | constant | ×0 | ×0 |  | `src/task/reviewer.ts:24` |
| [`parseFindings`](#interface-parseFindings) | function | ×0 | ×0 | The findings of a `submit_verdict` call, or a string that says what is wrong with `value`. | `src/task/reviewer.ts:104-121` |
| [`readReviewerOutput`](#interface-readReviewerOutput) | function | ×0 | ×0 | Reads the reviewer's run: its last valid verdict call and the usage of every message. | `src/task/reviewer.ts:170-180` |

<a id="interface-REVIEW_DIFF_ENV"></a>

**`REVIEW_DIFF_ENV`** · `src/task/reviewer.ts:25` · constant · ×2 files · ×2 uses

```ts
export const REVIEW_DIFF_ENV
```

<a id="interface-ReviewerRun"></a>

**`ReviewerRun`** · `src/task/reviewer.ts:203-217` · interface · ×2 files · ×3 uses

```ts
export interface ReviewerRun
```

<a id="interface-STUB_PREFIX"></a>

**`STUB_PREFIX`** · `src/task/reviewer.ts:27` · constant · ×2 files · ×3 uses

```ts
export const STUB_PREFIX
```

How an earlier review's tool result reaches the reviewer's model (`pi/reviewer-tool.ts`).

<a id="interface-runReviewer"></a>

**`runReviewer`** · `src/task/reviewer.ts:230-260` · function · ×2 files · ×2 uses

```ts
export async function runReviewer(input: ReviewerLaunch): Promise<ReviewerRun>
```

One run of a reviewer child: the diff behind `read_diff`, the verdict read from its events.

<a id="interface-verdictEnding"></a>

**`verdictEnding`** · `src/task/reviewer.ts:192-194` · function · ×2 files · ×3 uses

```ts
export function verdictEnding(isThread: boolean): string
```

How the reviewer finishes: on a t3 thread with its handoff, on Pi with the verdict tool.

<a id="interface-gatesSection"></a>

**`gatesSection`** · `src/task/reviewer.ts:287-292` · function · ×1 files · ×2 uses

```ts
export function gatesSection(gates: GateData[]): string[]
```

The prompt lines on the gates the reviewed state passed (each step's command, time and output tail, which names a
test step's files): the reviewer reads them instead of running them again.

<a id="interface-lastReviewerWrite"></a>

**`lastReviewerWrite`** · `src/task/reviewer.ts:197-201` · function · ×1 files · ×1 uses

```ts
export async function lastReviewerWrite(dir: string): Promise<number | null>
```

When a reviewer last wrote a session file in `dir` (epoch ms), null before any.

<a id="interface-parseVerdict"></a>

**`parseVerdict`** · `src/task/reviewer.ts:152-159` · function · ×1 files · ×1 uses

```ts
export function parseVerdict(value: unknown): Verdict | string
```

A verdict in `submit_verdict`'s parameters (a thread's handoff has the same), or a string that says what is wrong with it.

<a id="interface-readDiffText"></a>

**`readDiffText`** · `src/task/reviewer.ts:90-101` · function · ×1 files · ×1 uses

```ts
export function readDiffText(json: string, paths?: readonly string[]): string
```

`read_diff`'s text of the diff file `json` (`{paths, patch}`): all of it, or only `paths` when given.

<a id="interface-reviewPatch"></a>

**`reviewPatch`** · `src/task/reviewer.ts:38-44` · function · ×1 files · ×1 uses

```ts
export function reviewPatch(diff: Pick<TaskDiff, "paths" | "patch">, maxChars: number): string
```

The patch as the reviewer gets it: every changed path first, then the patch cut at `maxChars`.
- The header list survives any cut, capped at `PATHS_MAX`
- A cut adds a marker naming, uncapped, the file the cut falls in (its left-out and total lines) and every later
  file with its section's line count, so the reviewer knows exactly what it has not seen

<a id="interface-ReviewerLaunch"></a>

**`ReviewerLaunch`** · `src/task/reviewer.ts:219-227` · interface · ×0 files · ×0 uses

```ts
export interface ReviewerLaunch extends RoleLaunch
```

<a id="interface-ReviewerOutput"></a>

**`ReviewerOutput`** · `src/task/reviewer.ts:161-167` · interface · ×0 files · ×0 uses

```ts
export interface ReviewerOutput
```

<a id="interface-VERDICT_TOOL"></a>

**`VERDICT_TOOL`** · `src/task/reviewer.ts:24` · constant · ×0 files · ×0 uses

```ts
export const VERDICT_TOOL
```

<a id="interface-parseFindings"></a>

**`parseFindings`** · `src/task/reviewer.ts:104-121` · function · ×0 files · ×0 uses

```ts
export function parseFindings(value: unknown): Finding[] | string
```

The findings of a `submit_verdict` call, or a string that says what is wrong with `value`.

<a id="interface-readReviewerOutput"></a>

**`readReviewerOutput`** · `src/task/reviewer.ts:170-180` · function · ×0 files · ×0 uses

```ts
export function readReviewerOutput(events: readonly PiEvent[]): ReviewerOutput
```

Reads the reviewer's run: its last valid verdict call and the usage of every message.
