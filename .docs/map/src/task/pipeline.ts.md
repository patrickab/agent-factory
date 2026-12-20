# `src/task/pipeline.ts`

Control flow of one task round over injected steps: gates, protected paths, tests, map gaps, then reviewing or merging.

`runRound` runs everything after a coder turn (open rebase check, gates unless fast lane, diff, protected paths, named test files, map gaps, queued messages, commit-message ask) and returns drafts ending in `reviewing` (in a wave) or `merging`. `runMerge` turns a MergeOutcome into entries (conflict/gates/map rounds, blocked, done). `reviewedDrafts` applies a wave reviewer's verdict; `commitAnswerDrafts` applies the coder's commit message answer. No Pi, git or spawn of its own.

Consumes:
- PipelineSteps injected by ops.ts
- runGates (gates.ts), commitmsg.ts, map-gaps NO_MAP_GAPS, state.ts drafts/feedback texts

Provides:
- runRound, runMerge, reviewedDrafts, commitAnswerDrafts, commitAskDraft, messageRoundDrafts
- PipelineSteps (incl. `scope()`: wave, plan and task the round's gate facts name), RoundResult

Invariants:
- A passed round does not merge: the caller merges once it knows the run was not aborted
- Exit INFRA_EXIT (75) from a hook/gate blocks the task `infra:` without feedback to the coder
- A conflict round is not charged against maxRounds; after CONFLICT_TASKS (2) in a row the task blocks
- A merge refused for conflict markers is a conflict round whose feedback lists the marked files
- Map headers/overviews are asked once per task (`mapReturned`); stale notes every round
- A queued user message goes first: it starts a coder turn right after the round
- A fast-lane task's rounds run no gates; its merge runs gates and task_gates
- A round with an empty diff ends done/no_changes only when the main checkout has no status entry new since the task's start; else blocked `main_checkout_changed: ...` listing those paths
- Round gates are recorded as gate facts of kind `task`

Facts:
- DECISION GATE: `nextRound` decides whether a task gets another round (roundsUsed vs settings.maxRounds)

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/commitmsg.ts`](commitmsg.ts.md)
- [`src/task/gates.ts`](gates.ts.md)
- [`src/task/map-gaps.ts`](map-gaps.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/state.ts`](state.ts.md)

## Imported by

- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/task/ops.ts`](ops.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`PipelineSteps`](#interface-PipelineSteps) | interface | ×1 | ×1 |  | `src/task/pipeline.ts:24-51` |
| [`RoundResult`](#interface-RoundResult) | interface | ×1 | ×2 |  | `src/task/pipeline.ts:53-59` |
| [`commitAnswerDrafts`](#interface-commitAnswerDrafts) | function | ×1 | ×1 | The entries after the coder answered the commit message ask of a round that passed into `passedInto`: the message (the… | `src/task/pipeline.ts:69-73` |
| [`messageRoundDrafts`](#interface-messageRoundDrafts) | function | ×1 | ×1 | The round a queued message gets after round `round` ended. That message starts a coder turn right after the boundary,… | `src/task/pipeline.ts:84-86` |
| [`reviewedDrafts`](#interface-reviewedDrafts) | function | ×1 | ×1 | The entries of the wave reviewer's verdict on a task resting `reviewing` in the snapshot's round (`/factory reviewed`):… | `src/task/pipeline.ts:223-230` |
| [`runMerge`](#interface-runMerge) | function | ×1 | ×1 | The entries after `merging`: the merge gates, the merge and the state it ends in. | `src/task/pipeline.ts:106-142` |
| [`runRound`](#interface-runRound) | function | ×1 | ×1 | Everything after a coder turn: hooks, gates, protected paths, named test files, map gaps, then `reviewing` in a wave,… | `src/task/pipeline.ts:145-215` |
| [`commitAskDraft`](#interface-commitAskDraft) | function | ×0 | ×0 |  | `src/task/pipeline.ts:61-63` |

<a id="interface-PipelineSteps"></a>

**`PipelineSteps`** · `src/task/pipeline.ts:24-51` · interface · ×1 files · ×1 uses

```ts
export interface PipelineSteps
```

<a id="interface-RoundResult"></a>

**`RoundResult`** · `src/task/pipeline.ts:53-59` · interface · ×1 files · ×2 uses

```ts
export interface RoundResult
```

<a id="interface-commitAnswerDrafts"></a>

**`commitAnswerDrafts`** · `src/task/pipeline.ts:69-73` · function · ×1 files · ×1 uses

```ts
export function commitAnswerDrafts(snapshot: Snapshot, answer: string, passedInto: State, pendingMessages: boolean): RoundResult
```

The entries after the coder answered the commit message ask of a round that passed into `passedInto`: the message
(the task title when the answer is not a valid one) and that state, or a message round when a user message is queued.

<a id="interface-messageRoundDrafts"></a>

**`messageRoundDrafts`** · `src/task/pipeline.ts:84-86` · function · ×1 files · ×1 uses

```ts
export function messageRoundDrafts(round: number): Draft[]
```

The round a queued message gets after round `round` ended. That message starts a coder turn right after the
boundary, with no `before_agent_start`.

<a id="interface-reviewedDrafts"></a>

**`reviewedDrafts`** · `src/task/pipeline.ts:223-230` · function · ×1 files · ×1 uses

```ts
export function reviewedDrafts(snapshot: Snapshot, review: ReviewData): RoundResult
```

The entries of the wave reviewer's verdict on a task resting `reviewing` in the snapshot's round (`/factory
reviewed`): the `factory-review` entry, then `merging` when it approves; with a blocker or major finding the next
round and its feedback (only those findings), or `blocked`, `max_rounds: review`, when the run's rounds are used up;
`blocked`, `review_<status>`, when the reviewer gave no verdict.

<a id="interface-runMerge"></a>

**`runMerge`** · `src/task/pipeline.ts:106-142` · function · ×1 files · ×1 uses

```ts
export async function runMerge(snapshot: Snapshot, config: FactoryConfig, steps: PipelineSteps): Promise<Draft[]>
```

The entries after `merging`: the merge gates, the merge and the state it ends in.

<a id="interface-runRound"></a>

**`runRound`** · `src/task/pipeline.ts:145-215` · function · ×1 files · ×1 uses

```ts
export async function runRound(snapshot: Snapshot, steps: PipelineSteps): Promise<RoundResult>
```

Everything after a coder turn: hooks, gates, protected paths, named test files, map gaps, then `reviewing` in a wave, else `merging`.

<a id="interface-commitAskDraft"></a>

**`commitAskDraft`** · `src/task/pipeline.ts:61-63` · function · ×0 files · ×0 uses

```ts
export function commitAskDraft(round: number): CommitAskDraft
```
