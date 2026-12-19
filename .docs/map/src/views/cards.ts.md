# `src/views/cards.ts`

The card of each factory event (task, wave, insights, scout, proof, release, contract, decision) and its agent text

Builds `FactoryCard`s on `base/card.ts` from views; surfaces render a card as is and never compute one. `cardText` is the agent's text (head line, `label: text` rows, findings, text, `next:`), `cardLine` the one-line form, `present` builds a card plus scrubbed text (a throwing build becomes a quiet fallback card), `notice`/`lineNotice` make Notices with the model's brief beside the full text. Pure, no I/O, no Pi import.

Consumes:
- base/card.ts card model
- views/agent-view.ts scrub
- selectionText and failingTests (task/gates.ts)
- CHARS_PER_TOKEN (agents/agent-contexts.ts) for the tool input estimate note
- RUNTIME_PARTS, CONTEXT_PART_KINDS and the insights section types of answers.ts
- TaskView, WaveView, ScoutView, ProofView, ReleaseStatus, Promotion, ContractChange, Notice, WaveTable, Insights types

Provides:
- taskCard, waveCard, waveTableCard, insightsCard, scoutCard, proofCard, releaseCard, promotionCard, contractCard, decision, cardTask, changeRow
- cardText, cardLine, present, notice, lineNotice, BriefOptions, fenced, slotWait, unreachableTasks, waveState, taskState, scoutEndTitle
- The task card's `tests` row: the task's latest gate selection (`12/103` or `all: <reason>`), absent without one
- waveTableCard: text holds two fenced CSV blocks (one line per agent, then sums by role) with columns tool_<name>_calls/_out_tokens/_in_tokens; flow and the estimate note as rows
- insightsCard: an `action` card; text is a totals line, one line per role, per role and metric the outlier count with threshold and median then the 3 largest, over all waves one line per landed plan, then the sections context, runtime, tool input, overhead, parallelism, failed calls, waiting, provider errors and specifications; no lanes or boxes
- One line builder per insights section (contextLines, runtimeLines, toolInputLines, overheadLines, parallelismLines, failureLines, waitingLines, errorLines, specificationOutcomeLines): each takes its answer type and returns its heading plus lines
- releaseCard: an `action` card, attention when the last promotion failed; rows current, master, one `waiting` per commit subject, running, the last promotion, next
- A notice's brief: the card head; one line of landing, why, interrupted tasks, gates failed/failing, error and the first failing test or error line of its output (each clipped to 160 chars); `next:` and `details:` (log/report path, or waves.get/tasks.get/scouts.get id, or the caller's pointer)

Invariants:
- Tone `attention` only for what needs a ruling; everything else is `quiet`
- A card that cannot be built is a quiet card titled `fallback`: an action that happened is never reported failed
- `FactoryCard.cost` is in cents; every other cost is unrounded dollars
- A card has no undefined field and no empty list: it survives a JSON round trip unchanged
- `present` leaves out of the agent text what the agent sent itself (`sent`)
- A brief is at most three lines unless `withText` keeps the card's text (a question) whole; a lineNotice's brief is its one-line text
- The brief's details pointer keeps its path (home as ~); the rest of the brief is scrubbed like the text
- Wave table: a role's figure columns appear only when a row has that role; tool columns are the union of used tools, sorted, empty cells for unused ones
- insights text caps outliers at 3 per role and metric; the answer's JSON keeps every outlier
- Insights section lines cap lists at 5 items (10 provider events) with `+N more`; the answer keeps all
- Runtime lines show every RUNTIME_PARTS part, `unaccounted` included; a null breakdown, error log or launch reads as unknown because its waves predate the run facts
- A section with nothing to show returns no lines (specifications null in a wave scope)

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/views/agent-view.ts`](agent-view.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)

## Imported by

- [`src/actions/actions-brainstorm.ts`](../actions/actions-brainstorm.ts.md)
- [`src/actions/actions-contracts.ts`](../actions/actions-contracts.ts.md)
- [`src/actions/actions-gates.ts`](../actions/actions-gates.ts.md)
- [`src/actions/actions-insights.ts`](../actions/actions-insights.ts.md)
- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/actions/actions-release.ts`](../actions/actions-release.ts.md)
- [`src/actions/actions-scouts.ts`](../actions/actions-scouts.ts.md)
- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/actions/factory-tool.ts`](../actions/factory-tool.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/brainstorm-session.ts`](../pi/brainstorm-session.ts.md)
- [`src/pi/scout-tool.ts`](../pi/scout-tool.ts.md)
- [`src/views/plan-card.ts`](plan-card.ts.md)
- [`src/views/view-rows.ts`](view-rows.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`notice`](#interface-notice) | function | ×6 | ×16 | The notice `key` to `origin` of the card `build` makes; a card that cannot be built is a quiet one titled `title`. | `src/views/cards.ts:777-780` |
| [`lineNotice`](#interface-lineNotice) | function | ×4 | ×8 | `notice`, its text one line (`cardLine`): for a notice that only informs, details stay with `waves.get`. | `src/views/cards.ts:783-787` |
| [`decision`](#interface-decision) | function | ×3 | ×12 | A supervisor's action on a card's subject as a decision: no findings, `text` what was sent or changed, `rows` (given)… | `src/views/cards.ts:630-633` |
| [`waveCard`](#interface-waveCard) | function | ×3 | ×14 | A wave: tag, id, stage, cost, progress, its tasks, every fact of its stage; the open findings. | `src/views/cards.ts:164-207` |
| [`fenced`](#interface-fenced) | function | ×2 | ×3 | `text` as a fenced block (output, logs): code, never markdown. | `src/views/cards.ts:54-57` |
| [`present`](#interface-present) | function | ×2 | ×2 | The card `build` makes (the first of several: the others are its subjects, `tasks.wait`'s) and the agent's text of… | `src/views/cards.ts:707-716` |
| [`proofCard`](#interface-proofCard) | function | ×2 | ×3 | A gate proof: id, state, branch and commit, each step; the failing step's tail as text. | `src/views/cards.ts:232-247` |
| [`scoutCard`](#interface-scoutCard) | function | ×2 | ×4 |  | `src/views/cards.ts:215-229` |
| [`scoutEndTitle`](#interface-scoutEndTitle) | function | ×2 | ×2 | `scout &lt;id> reported`, or how it ended. | `src/views/cards.ts:211-213` |
| [`taskCard`](#interface-taskCard) | function | ×2 | ×8 |  | `src/views/cards.ts:94-120` |
| [`unreachableTasks`](#interface-unreachableTasks) | function | ×2 | ×2 | The pending tasks that never can start: a task they wait for, directly or through others, is cancelled. | `src/views/cards.ts:123-136` |
| [`waveState`](#interface-waveState) | function | ×2 | ×2 |  | `src/views/cards.ts:138-142` |
| [`cardTask`](#interface-cardTask) | function | ×1 | ×1 | A task: its title, state (`interrupted` over its own) and, once merged, its commit (a wave task's title is its commit's… | `src/views/cards.ts:158-161` |
| [`changeRow`](#interface-changeRow) | function | ×1 | ×1 | The row naming a changed part: added, removed or changed, by path and section. | `src/views/cards.ts:612-615` |
| [`contractCard`](#interface-contractCard) | function | ×1 | ×2 | `contracts.apply` changed a contract the wave's done tasks worked by. | `src/views/cards.ts:620-627` |
| [`insightsCard`](#interface-insightsCard) | function | ×1 | ×1 | The `insights` answer for an agent: totals, a line per role, the outliers by role and metric and, over all waves, a… | `src/views/cards.ts:446-480` |
| [`promotionCard`](#interface-promotionCard) | function | ×1 | ×1 | A promotion just started. | `src/views/cards.ts:283-287` |
| [`releaseCard`](#interface-releaseCard) | function | ×1 | ×1 | The release the factory runs against master: what waits, what runs, the last promotion. | `src/views/cards.ts:260-273` |
| [`slotWait`](#interface-slotWait) | constant | ×1 | ×1 | What a runner waits for (`waitingForSlot`), empty when nothing. | `src/views/cards.ts:61` |
| [`taskState`](#interface-taskState) | function | ×1 | ×2 |  | `src/views/cards.ts:84-86` |
| [`waveTableCard`](#interface-waveTableCard) | function | ×1 | ×1 | A wave's table: one CSV line per agent, then the sums by role; the flow and the estimate note as rows. | `src/views/cards.ts:395-420` |
| [`BriefOptions`](#interface-BriefOptions) | type | ×0 | ×0 | How a notice's brief departs from its card: `withText` keeps the card's text verbatim (a question or message the… | `src/views/cards.ts:752` |
| [`cardLine`](#interface-cardLine) | function | ×0 | ×0 | A card as one line: its head, the rows labelled `LINE_ROW_LABELS`, then `next:`. | `src/views/cards.ts:694-699` |
| [`cardText`](#interface-cardText) | function | ×0 | ×0 |  | `src/views/cards.ts:673-688` |
| [`contextLines`](#interface-contextLines) | function | ×0 | ×0 | Context cost per role: tokens summed and median per agent, cache share, and the launch context by part. | `src/views/cards.ts:498-507` |
| [`errorLines`](#interface-errorLines) | function | ×0 | ×0 | Provider events: counts by kind, incidents by provider, then the latest events. | `src/views/cards.ts:580-595` |
| [`failureLines`](#interface-failureLines) | function | ×0 | ×0 | The tools with most failed calls, by role. | `src/views/cards.ts:559-567` |
| [`overheadLines`](#interface-overheadLines) | function | ×0 | ×0 | Orchestration overhead: cost and output of orchestrators, architects and scouts, and each wave's time to its first task. | `src/views/cards.ts:540-546` |
| [`parallelismLines`](#interface-parallelismLines) | function | ×0 | ×0 | Effective parallelism per wave (agent time over wall time) and its five numbers. | `src/views/cards.ts:549-556` |
| [`runtimeLines`](#interface-runtimeLines) | function | ×0 | ×0 | Runtime: the parts of the summed wall time with its gates and slowest gate steps, then each wave's parts. | `src/views/cards.ts:515-528` |
| [`specificationOutcomeLines`](#interface-specificationOutcomeLines) | function | ×0 | ×0 | Each specification's inputs against its outcome; nothing in a wave scope. | `src/views/cards.ts:598-609` |
| [`toolInputLines`](#interface-toolInputLines) | function | ×0 | ×0 | Per role: the tools with the largest share of its tool input, an estimate from characters. | `src/views/cards.ts:531-537` |
| [`waitingLines`](#interface-waitingLines) | function | ×0 | ×0 | Per role: the share of its wall time spent waiting, and its rows that waited the largest share. | `src/views/cards.ts:570-577` |

<a id="interface-notice"></a>

**`notice`** · `src/views/cards.ts:777-780` · function · ×6 files · ×16 uses

```ts
export function notice(key: string, origin: string, title: string, build: () => FactoryCard, options: BriefOptions = {}): Notice
```

The notice `key` to `origin` of the card `build` makes; a card that cannot be built is a quiet one titled `title`.

<a id="interface-lineNotice"></a>

**`lineNotice`** · `src/views/cards.ts:783-787` · function · ×4 files · ×8 uses

```ts
export function lineNotice(key: string, origin: string, title: string, build: () => FactoryCard): Notice
```

`notice`, its text one line (`cardLine`): for a notice that only informs, details stay with `waves.get`.

<a id="interface-decision"></a>

**`decision`** · `src/views/cards.ts:630-633` · function · ×3 files · ×12 uses

```ts
export function decision(subject: FactoryCard, title: string, text?: string, rows?: CardRow[]): FactoryCard
```

A supervisor's action on a card's subject as a decision: no findings, `text` what was sent or changed, `rows` (given) instead of the subject's.

<a id="interface-waveCard"></a>

**`waveCard`** · `src/views/cards.ts:164-207` · function · ×3 files · ×14 uses

```ts
export function waveCard(view: WaveView, title: string, tone: CardTone = "quiet", kind: CardKind = "wave"): FactoryCard
```

A wave: tag, id, stage, cost, progress, its tasks, every fact of its stage; the open findings.

<a id="interface-fenced"></a>

**`fenced`** · `src/views/cards.ts:54-57` · function · ×2 files · ×3 uses

```ts
export function fenced(text: string | null | undefined, lang = ""): string | undefined
```

`text` as a fenced block (output, logs): code, never markdown.

<a id="interface-present"></a>

**`present`** · `src/views/cards.ts:707-716` · function · ×2 files · ×2 uses

```ts
export function present(build: () => FactoryCard | FactoryCard[], fallback: string, keepPaths = false, sent: unknown[] = []): { card: FactoryCard; text: string }
```

The card `build` makes (the first of several: the others are its subjects, `tasks.wait`'s) and the agent's text of
them, scrubbed (`keepPaths`: see `scrub`). A build that throws is a quiet card titled `fallback`, and that its text.
The text leaves out the card's text and rows that are one of `sent` (the request or message the agent sent): the card
shows it to people, the agent holds it already.

<a id="interface-proofCard"></a>

**`proofCard`** · `src/views/cards.ts:232-247` · function · ×2 files · ×3 uses

```ts
export function proofCard(proof: ProofView, title: string, tone: CardTone = "quiet"): FactoryCard
```

A gate proof: id, state, branch and commit, each step; the failing step's tail as text.

<a id="interface-scoutCard"></a>

**`scoutCard`** · `src/views/cards.ts:215-229` · function · ×2 files · ×4 uses

```ts
export function scoutCard(scout: ScoutView, title: string, tone: CardTone = "quiet"): FactoryCard
```

<a id="interface-scoutEndTitle"></a>

**`scoutEndTitle`** · `src/views/cards.ts:211-213` · function · ×2 files · ×2 uses

```ts
export function scoutEndTitle(scout: ScoutView): string
```

`scout <id> reported`, or how it ended.

<a id="interface-taskCard"></a>

**`taskCard`** · `src/views/cards.ts:94-120` · function · ×2 files · ×8 uses

```ts
export function taskCard(task: TaskView, title: string, tone: CardTone = "quiet", kind: CardKind = "task"): FactoryCard
```

<a id="interface-unreachableTasks"></a>

**`unreachableTasks`** · `src/views/cards.ts:123-136` · function · ×2 files · ×2 uses

```ts
export function unreachableTasks(tasks: WaveView["tasks"]): string[]
```

The pending tasks that never can start: a task they wait for, directly or through others, is cancelled.

<a id="interface-waveState"></a>

**`waveState`** · `src/views/cards.ts:138-142` · function · ×2 files · ×2 uses

```ts
export function waveState(view: WaveView): string
```

<a id="interface-cardTask"></a>

**`cardTask`** · `src/views/cards.ts:158-161` · function · ×1 files · ×1 uses

```ts
export function cardTask({ key, title, state, interrupted, merged }: { key: string; title: string; state: string; interrupted: boolean; merged: string | null }): CardTask
```

A task: its title, state (`interrupted` over its own) and, once merged, its commit (a wave task's title is its commit's subject).

<a id="interface-changeRow"></a>

**`changeRow`** · `src/views/cards.ts:612-615` · function · ×1 files · ×1 uses

```ts
export function changeRow(change: ContractChange): CardRow
```

The row naming a changed part: added, removed or changed, by path and section.

<a id="interface-contractCard"></a>

**`contractCard`** · `src/views/cards.ts:620-627` · function · ×1 files · ×2 uses

```ts
export function contractCard(view: WaveView, name: string, changes: readonly ContractChange[], done: readonly string[]): FactoryCard
```

`contracts.apply` changed a contract the wave's done tasks worked by.

<a id="interface-insightsCard"></a>

**`insightsCard`** · `src/views/cards.ts:446-480` · function · ×1 files · ×1 uses

```ts
export function insightsCard(answer: Insights): FactoryCard
```

The `insights` answer for an agent: totals, a line per role, the outliers by role and metric and, over all waves, a line per landed plan.

<a id="interface-promotionCard"></a>

**`promotionCard`** · `src/views/cards.ts:283-287` · function · ×1 files · ×1 uses

```ts
export function promotionCard(promotion: Promotion): FactoryCard
```

A promotion just started.

<a id="interface-releaseCard"></a>

**`releaseCard`** · `src/views/cards.ts:260-273` · function · ×1 files · ×1 uses

```ts
export function releaseCard(status: ReleaseStatus): FactoryCard
```

The release the factory runs against master: what waits, what runs, the last promotion.

<a id="interface-slotWait"></a>

**`slotWait`** · `src/views/cards.ts:61` · constant · ×1 files · ×1 uses

```ts
export const slotWait
```

What a runner waits for (`waitingForSlot`), empty when nothing.

<a id="interface-taskState"></a>

**`taskState`** · `src/views/cards.ts:84-86` · function · ×1 files · ×2 uses

```ts
export function taskState(task: TaskView): string
```

<a id="interface-waveTableCard"></a>

**`waveTableCard`** · `src/views/cards.ts:395-420` · function · ×1 files · ×1 uses

```ts
export function waveTableCard(table: WaveTable): FactoryCard
```

A wave's table: one CSV line per agent, then the sums by role; the flow and the estimate note as rows.

<a id="interface-BriefOptions"></a>

**`BriefOptions`** · `src/views/cards.ts:752` · type · ×0 files · ×0 uses

```ts
export type BriefOptions
```

How a notice's brief departs from its card: `withText` keeps the card's text verbatim (a question or message the
supervisor acts on exactly); `details` names where the rest is read when the card cannot (a plan's store).

<a id="interface-cardLine"></a>

**`cardLine`** · `src/views/cards.ts:694-699` · function · ×0 files · ×0 uses

```ts
export function cardLine(built: FactoryCard): string
```

A card as one line: its head, the rows labelled `LINE_ROW_LABELS`, then `next:`.

<a id="interface-cardText"></a>

**`cardText`** · `src/views/cards.ts:673-688` · function · ×0 files · ×0 uses

```ts
export function cardText(built: FactoryCard): string
```

<a id="interface-contextLines"></a>

**`contextLines`** · `src/views/cards.ts:498-507` · function · ×0 files · ×0 uses

```ts
export function contextLines(context: Partial<Record<string, RoleContext>>): string[]
```

Context cost per role: tokens summed and median per agent, cache share, and the launch context by part.

<a id="interface-errorLines"></a>

**`errorLines`** · `src/views/cards.ts:580-595` · function · ×0 files · ×0 uses

```ts
export function errorLines(errors: ErrorLog | null): string[]
```

Provider events: counts by kind, incidents by provider, then the latest events.

<a id="interface-failureLines"></a>

**`failureLines`** · `src/views/cards.ts:559-567` · function · ×0 files · ×0 uses

```ts
export function failureLines(failures: readonly ToolFailures[] | null): string[]
```

The tools with most failed calls, by role.

<a id="interface-overheadLines"></a>

**`overheadLines`** · `src/views/cards.ts:540-546` · function · ×0 files · ×0 uses

```ts
export function overheadLines({ cost, costShare, output, outputShare, firstTask }: OrchestrationOverhead): string[]
```

Orchestration overhead: cost and output of orchestrators, architects and scouts, and each wave's time to its first task.

<a id="interface-parallelismLines"></a>

**`parallelismLines`** · `src/views/cards.ts:549-556` · function · ×0 files · ×0 uses

```ts
export function parallelismLines({ waves, box }: ParallelismInsight): string[]
```

Effective parallelism per wave (agent time over wall time) and its five numbers.

<a id="interface-runtimeLines"></a>

**`runtimeLines`** · `src/views/cards.ts:515-528` · function · ×0 files · ×0 uses

```ts
export function runtimeLines(runtime: RuntimeInsight): string[]
```

Runtime: the parts of the summed wall time with its gates and slowest gate steps, then each wave's parts.

<a id="interface-specificationOutcomeLines"></a>

**`specificationOutcomeLines`** · `src/views/cards.ts:598-609` · function · ×0 files · ×0 uses

```ts
export function specificationOutcomeLines(specifications: readonly SpecificationOutcome[] | null): string[]
```

Each specification's inputs against its outcome; nothing in a wave scope.

<a id="interface-toolInputLines"></a>

**`toolInputLines`** · `src/views/cards.ts:531-537` · function · ×0 files · ×0 uses

```ts
export function toolInputLines(toolInput: Partial<Record<string, ToolInputShare[]>>): string[]
```

Per role: the tools with the largest share of its tool input, an estimate from characters.

<a id="interface-waitingLines"></a>

**`waitingLines`** · `src/views/cards.ts:570-577` · function · ×0 files · ×0 uses

```ts
export function waitingLines(waiting: Partial<Record<string, RoleWaiting>>): string[]
```

Per role: the share of its wall time spent waiting, and its rows that waited the largest share.
