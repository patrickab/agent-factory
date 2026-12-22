# `src/views`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                    | Description |
| ------------------------------------------------------- | --- |
| [`agent-view.ts`](views/agent-view.ts.md)               | What holds for every text an agent reads: `scrub` (no paths/homes/full uuids) and one-line errors with the way out. |
| [`brainstorm-answer.ts`](views/brainstorm-answer.ts.md) | Builds the brainstorm answer (`brainstorm.get`): logs plus a relation graph over plans, waves, tasks and agents. |
| [`cards.ts`](views/cards.ts.md)                         | The card of each factory event (task, wave, insights, scout, proof, release, workspace, decision) and its agent text |
| [`plan-answer.ts`](views/plan-answer.ts.md)             | The `plans.get` answer and what plan views and the report share: stage text, served specifications, specification costs. |
| [`plan-card.ts`](views/plan-card.ts.md)                 | The plan's lean landing card for the supervisor: commit, cost, time, counts, new owner notes and where the details are. |
| [`session-widget.ts`](views/session-widget.ts.md)       | Pure drawing and click model of the session widget: the factory tree and agents table on one grid, windowed by height. |
| [`task-detail.ts`](views/task-detail.ts.md)             | Markdown detail views of a task, a wave's orchestrator and reviewer and a plan's architect. |
| [`tree-input.ts`](views/tree-input.ts.md)               | The one assembly of the factory tree's input over wave looks (`waves.list`, Pi widget), plus the notifier's inputs. |
| [`view-fixtures.ts`](views/view-fixtures.ts.md)         | Deterministic fixture views for view tests, plus the published answer samples and answer-shape regeneration. |
| [`view-rows.ts`](views/view-rows.ts.md)                 | The factory tree and agents table view model (contract factory-tree) every surface renders; pure. |
| [`wave-answers.ts`](views/wave-answers.ts.md)           | The answers of `waves.get` (waveDetail) and `waves.list` (listWaveAnswer). |

## Imports from

- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/notify/`](notify.md)
- [`src/plan/`](plan.md)
- [`src/stats/`](stats.md)
- [`src/task/`](task.md)
- [`src/wave/`](wave.md)
- [`src/workspace/`](workspace.md)

## Imported by

- [`scripts/`](../scripts.md)
- [`src/`](../src.md)
- [`src/actions/`](actions.md)
- [`src/notify/`](notify.md)
- [`src/pi/`](pi.md)
- [`src/stats/`](stats.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`notice`](views/cards.ts.md#interface-notice) | function | ×6 | ×17 | The notice `key` to `origin` of the card `build` makes; a card that cannot be built is a quiet one titled `title`. | `src/views/cards.ts:958-961` |
| [`factoryToolError`](views/agent-view.ts.md#interface-factoryToolError) | function | ×4 | ×5 | A failed tool call as the agent's one line; an error that is not a `FactoryError` is `failed`. | `src/views/agent-view.ts:52-55` |
| [`lineNotice`](views/cards.ts.md#interface-lineNotice) | function | ×4 | ×9 | `notice`, its text one line (`cardLine`): for a notice that only informs, details stay with `waves.get`. | `src/views/cards.ts:964-968` |
| [`TreeInput`](views/view-rows.ts.md#interface-TreeInput) | type | ×3 | ×4 | What `factoryTree` and `agentTable` are built from: state files only. `ended`: the folds of the session's ended waves… | `src/views/view-rows.ts:464-476` |
| [`agentError`](views/agent-view.ts.md#interface-agentError) | function | ×3 | ×3 | An error as one line: `code: message · next: the way out`. | `src/views/agent-view.ts:47-49` |
| [`decision`](views/cards.ts.md#interface-decision) | function | ×3 | ×13 | A supervisor's action on a card's subject as a decision: no findings, `text` what was sent or changed, `rows` (given)… | `src/views/cards.ts:811-814` |
| [`fenced`](views/cards.ts.md#interface-fenced) | function | ×2 | ×3 | `text` as a fenced block (output, logs): code, never markdown. | `src/views/cards.ts:59-62` |
| [`planStageText`](views/plan-answer.ts.md#interface-planStageText) | function | ×2 | ×3 | The plan's stage in one line, alike in `plans.get`, `plans.report` and `run/report.md`. | `src/views/plan-answer.ts:27-31` |
| [`present`](views/cards.ts.md#interface-present) | function | ×2 | ×2 | The card `build` makes (the first of several: the others are its subjects, `tasks.wait`'s) and the agent's text of… | `src/views/cards.ts:888-897` |
| [`proofCard`](views/cards.ts.md#interface-proofCard) | function | ×2 | ×3 | A gate proof: id, state, branch and commit, each step; the failing step's tail as text. | `src/views/cards.ts:402-417` |
| [`scoutCard`](views/cards.ts.md#interface-scoutCard) | function | ×2 | ×4 |  | `src/views/cards.ts:324-338` |
| [`scoutEndTitle`](views/cards.ts.md#interface-scoutEndTitle) | function | ×2 | ×2 | `scout &lt;id> reported`, or how it ended. | `src/views/cards.ts:320-322` |
| [`taskCard`](views/cards.ts.md#interface-taskCard) | function | ×2 | ×7 |  | `src/views/cards.ts:99-125` |
| [`waveCard`](views/cards.ts.md#interface-waveCard) | function | ×2 | ×12 | A wave: tag, id, stage, cost, progress, its tasks, every fact of its stage; the open findings. | `src/views/cards.ts:274-316` |
| [`waveState`](views/cards.ts.md#interface-waveState) | function | ×2 | ×2 |  | `src/views/cards.ts:143-147` |
| [`AnswerShapes`](views/view-fixtures.ts.md#interface-AnswerShapes) | type | ×1 | ×1 | The shape file `answer-shapes.json`: one shape per action. | `src/views/view-fixtures.ts:512` |
| [`LISTED_WINDOW`](views/view-rows.ts.md#interface-LISTED_WINDOW) | constant | ×1 | ×1 | The agents window of a listing without `all`: its waves' window. | `src/views/view-rows.ts:44` |
| [`MIN_WIDGET_LINES`](views/session-widget.ts.md#interface-MIN_WIDGET_LINES) | constant | ×1 | ×1 | The header line and one more. | `src/views/session-widget.ts:521` |
| [`SPINNER_FRAME_MS`](views/session-widget.ts.md#interface-SPINNER_FRAME_MS) | constant | ×1 | ×2 | Milliseconds a frame of `SPINNER` stays. | `src/views/session-widget.ts:91` |
| [`TreeWave`](views/view-rows.ts.md#interface-TreeWave) | type | ×1 | ×1 | A wave for the tree: its view with its agents and runs and when it began and ended. | `src/views/view-rows.ts:41` |
| [`WidgetCanvas`](views/session-widget.ts.md#interface-WidgetCanvas) | interface | ×1 | ×1 |  | `src/views/session-widget.ts:146-151` |
| [`WidgetLine`](views/session-widget.ts.md#interface-WidgetLine) | interface | ×1 | ×1 |  | `src/views/session-widget.ts:132-139` |
| [`WidgetState`](views/session-widget.ts.md#interface-WidgetState) | interface | ×1 | ×1 | What the user set by mouse; the surface keeps one per Pi session. | `src/views/session-widget.ts:109-118` |
| [`WidgetTone`](views/session-widget.ts.md#interface-WidgetTone) | type | ×1 | ×1 |  | `src/views/session-widget.ts:21` |
| [`WidgetView`](views/session-widget.ts.md#interface-WidgetView) | interface | ×1 | ×1 |  | `src/views/session-widget.ts:140-145` |
| [`agentTable`](views/view-rows.ts.md#interface-agentTable) | function | ×1 | ×1 | The agents of `input.window`: every agent of the listed waves, and each plan agent and agent outside a wave that is… | `src/views/view-rows.ts:550-558` |
| [`answerSamples`](views/view-fixtures.ts.md#interface-answerSamples) | function | ×1 | ×1 | One full answer of each published action, over one fixture brainstorm, plan, waves and workspaces. | `src/views/view-fixtures.ts:497-507` |
| [`architectDetail`](views/task-detail.ts.md#interface-architectDetail) | function | ×1 | ×1 |  | `src/views/task-detail.ts:128-143` |
| [`blockedTasksCard`](views/cards.ts.md#interface-blockedTasksCard) | function | ×1 | ×1 | Several tasks blocked by one cause (`failureExcerpt`'s first two lines of each): one card naming each and its log. | `src/views/cards.ts:198-210` |
| [`brainstormAnswer`](views/brainstorm-answer.ts.md#interface-brainstormAnswer) | function | ×1 | ×1 |  | `src/views/brainstorm-answer.ts:61-109` |
| [`cardsToRule`](views/session-widget.ts.md#interface-cardsToRule) | function | ×1 | ×1 | The count of a session branch's cards waiting for a ruling: per subject the latest `factory-notice`, when its card's… | `src/views/session-widget.ts:41-61` |
| [`changeRow`](views/cards.ts.md#interface-changeRow) | function | ×1 | ×1 | The row naming a changed part: added, removed or changed, by path and section. | `src/views/cards.ts:793-796` |
| [`clicked`](views/session-widget.ts.md#interface-clicked) | function | ×1 | ×2 | The state after `click`; `detail` leaves it as it is. | `src/views/session-widget.ts:156-172` |
| [`contractCard`](views/cards.ts.md#interface-contractCard) | function | ×1 | ×2 | `contracts.apply` changed a contract the wave's done tasks worked by. | `src/views/cards.ts:801-808` |
| [`dragged`](views/session-widget.ts.md#interface-dragged) | function | ×1 | ×1 | The state while the upper edge is dragged to the screen row `screenY`; `from` is where the button went down. | `src/views/session-widget.ts:543-546` |
| [`factoryTree`](views/view-rows.ts.md#interface-factoryTree) | function | ×1 | ×1 | `now`: ISO time, the end of everything still open. | `src/views/view-rows.ts:506-544` |
| [`failureExcerpt`](views/cards.ts.md#interface-failureExcerpt) | function | ×1 | ×1 | The first lines of a task's failure (`&lt;argv> (exit N)` and its output), at most `FAILURE_EXCERPT_LINES`: the failed… | `src/views/cards.ts:178-182` |
| [`initialWidgetState`](views/session-widget.ts.md#interface-initialWidgetState) | function | ×1 | ×2 | Depth `default`, nothing toggled, sorted by `started` ascending, height null, scroll 0. | `src/views/session-widget.ts:121-123` |
| [`insightsCard`](views/cards.ts.md#interface-insightsCard) | function | ×1 | ×1 | The `insights` answer for an agent: totals, a line per role, the outliers by role and metric and, over all waves, a… | `src/views/cards.ts:617-652` |
| [`listWaveAnswer`](views/wave-answers.ts.md#interface-listWaveAnswer) | function | ×1 | ×1 | `waves.list`'s answer. | `src/views/wave-answers.ts:45-65` |
| [`noticeInputs`](views/tree-input.ts.md#interface-noticeInputs) | function | ×1 | ×1 | What notifications (`notify.ts`) judge for the Pi session `origin` of the repository `repo` (null: none), and its… | `src/views/tree-input.ts:84-106` |
| [`orchestratorDetail`](views/task-detail.ts.md#interface-orchestratorDetail) | function | ×1 | ×2 |  | `src/views/task-detail.ts:101-109` |
| [`planAnswer`](views/plan-answer.ts.md#interface-planAnswer) | function | ×1 | ×1 | The plan's specifications with their state and every wave of the plan with its tasks, computed from the waves' logs. | `src/views/plan-answer.ts:46-65` |
| [`planCard`](views/plan-card.ts.md#interface-planCard) | function | ×1 | ×1 | The plan's landing card for the supervisor; no wave tag or id. | `src/views/plan-card.ts:23-56` |
| [`planStageFields`](views/plan-answer.ts.md#interface-planStageFields) | function | ×1 | ×1 |  | `src/views/plan-answer.ts:22-24` |
| [`planWaves`](views/plan-answer.ts.md#interface-planWaves) | function | ×1 | ×1 | The plan of the store `store` and its waves, oldest first; `not_found` when the store is no plan. | `src/views/plan-answer.ts:14-20` |
| [`promotionCard`](views/cards.ts.md#interface-promotionCard) | function | ×1 | ×1 | A promotion just started. | `src/views/cards.ts:453-457` |
| [`regeneratedShapes`](views/view-fixtures.ts.md#interface-regeneratedShapes) | function | ×1 | ×1 | The shape file after regenerating it from the samples' shapes (contract `answer-version`): | `src/views/view-fixtures.ts:543-551` |
| [`releaseCard`](views/cards.ts.md#interface-releaseCard) | function | ×1 | ×1 | The release the factory runs against master: what waits, what runs, the last promotion. | `src/views/cards.ts:430-443` |
| [`reviewerDetail`](views/task-detail.ts.md#interface-reviewerDetail) | function | ×1 | ×1 |  | `src/views/task-detail.ts:118-126` |
| [`sampleShapes`](views/view-fixtures.ts.md#interface-sampleShapes) | function | ×1 | ×1 | The shape of each published sample, as JSON carries it; a `workspaces.get` view carries no version of its own. | `src/views/view-fixtures.ts:531-535` |
| [`scrolled`](views/session-widget.ts.md#interface-scrolled) | function | ×1 | ×1 | The state after the wheel moved `delta` lines over `total` lines. | `src/views/session-widget.ts:536-540` |
| [`servedSpecifications`](views/plan-answer.ts.md#interface-servedSpecifications) | function | ×1 | ×1 | The ids of `declared` that are specifications of the plan: an id removed from the brainstorm since serves none. | `src/views/plan-answer.ts:34-37` |
| [`specificationState`](views/plan-answer.ts.md#interface-specificationState) | function | ×1 | ×1 | A wave counts whole in every specification it serves, so their costs need not add up to the plan's total. | `src/views/plan-answer.ts:40-43` |
| [`taskDetail`](views/task-detail.ts.md#interface-taskDetail) | function | ×1 | ×1 |  | `src/views/task-detail.ts:78-93` |
| [`taskNoticeCard`](views/cards.ts.md#interface-taskNoticeCard) | function | ×1 | ×1 | A task's notice: its card, a blocked one's failure cut to its first error lines and the file that holds it whole. | `src/views/cards.ts:190-195` |
| [`taskState`](views/cards.ts.md#interface-taskState) | function | ×1 | ×2 |  | `src/views/cards.ts:89-91` |
| [`unreachableTasks`](views/cards.ts.md#interface-unreachableTasks) | function | ×1 | ×1 | The pending tasks that never can start: a task they wait for, directly or through others, is cancelled. | `src/views/cards.ts:128-141` |
| [`waveDetail`](views/wave-answers.ts.md#interface-waveDetail) | function | ×1 | ×1 | `waves.get`'s answer: the wave's view with its contracts, feedback, task reviews and each task's request and files, its… | `src/views/wave-answers.ts:21-31` |
| [`waveNoticeCard`](views/cards.ts.md#interface-waveNoticeCard) | function | ×1 | ×3 | A wave as a notice shows it: one status row (its tasks by state), only the tasks named by `changed` (their keys;… | `src/views/cards.ts:245-271` |
| [`waveTableCard`](views/cards.ts.md#interface-waveTableCard) | function | ×1 | ×1 | A wave's table: one CSV line per agent, then the sums by role; the flow and the estimate note as rows. | `src/views/cards.ts:566-591` |
| [`widgetLines`](views/session-widget.ts.md#interface-widgetLines) | function | ×1 | ×1 | Every line of the widget, top to bottom. None when every group and the table have no rows and `rulings` is 0. | `src/views/session-widget.ts:360-432` |
| [`windowed`](views/session-widget.ts.md#interface-windowed) | function | ×1 | ×1 | The lines drawn: all when `height` is null or holds them; else the first line, then `height - 1` lines from `1 +… | `src/views/session-widget.ts:529-533` |
| [`workspaceCard`](views/cards.ts.md#interface-workspaceCard) | function | ×1 | ×5 | A workspace: its branch and worktree, conflict, last land, review and idle expiry. | `src/views/cards.ts:359-379` |
| [`workspaceSyncCard`](views/cards.ts.md#interface-workspaceSyncCard) | function | ×1 | ×1 | A workspace's sync: what merged, the conflict it left, the packages reinstalled. | `src/views/cards.ts:389-399` |
| [`workspacesCard`](views/cards.ts.md#interface-workspacesCard) | function | ×1 | ×1 | The workspaces that hold a worktree, one row each. | `src/views/cards.ts:382-386` |

**`notice`** · `src/views/cards.ts:958-961` · function · ×6 files · ×17 uses

```ts
export function notice(key: string, origin: string, title: string, build: () => FactoryCard, options: BriefOptions = {}): Notice
```

The notice `key` to `origin` of the card `build` makes; a card that cannot be built is a quiet one titled `title`.

**`factoryToolError`** · `src/views/agent-view.ts:52-55` · function · ×4 files · ×5 uses

```ts
export function factoryToolError(error: unknown): string
```

A failed tool call as the agent's one line; an error that is not a `FactoryError` is `failed`.

**`lineNotice`** · `src/views/cards.ts:964-968` · function · ×4 files · ×9 uses

```ts
export function lineNotice(key: string, origin: string, title: string, build: () => FactoryCard): Notice
```

`notice`, its text one line (`cardLine`): for a notice that only informs, details stay with `waves.get`.

**`TreeInput`** · `src/views/view-rows.ts:464-476` · type · ×3 files · ×4 uses

```ts
export type TreeInput
```

What `factoryTree` and `agentTable` are built from: state files only. `ended`: the folds of the session's ended waves
left out of `waves`; `unknown`: those of them whose record could not be read or computed; `maps`, `planIdentities`:
by plan store, every store of `waves`, `ended` and `plans` has its identity; `others`: the agents outside the waves and plans (`sessionAgents`);
`workspaces`: the open workspaces of the listing; `window`: which agents the table's rows are; `at`: ISO, when it was read.

**`agentError`** · `src/views/agent-view.ts:47-49` · function · ×3 files · ×3 uses

```ts
export function agentError(error: { code: string; message: string; detail?: { force?: boolean } }): string
```

An error as one line: `code: message · next: the way out`.

**`decision`** · `src/views/cards.ts:811-814` · function · ×3 files · ×13 uses

```ts
export function decision(subject: FactoryCard, title: string, text?: string, rows?: CardRow[]): FactoryCard
```

A supervisor's action on a card's subject as a decision: no findings, `text` what was sent or changed, `rows` (given) instead of the subject's.

**`fenced`** · `src/views/cards.ts:59-62` · function · ×2 files · ×3 uses

```ts
export function fenced(text: string | null | undefined, lang = ""): string | undefined
```

`text` as a fenced block (output, logs): code, never markdown.

**`planStageText`** · `src/views/plan-answer.ts:27-31` · function · ×2 files · ×3 uses

```ts
export function planStageText({ stage, landed, landingFailure }: PlanStageFields): string
```

The plan's stage in one line, alike in `plans.get`, `plans.report` and `run/report.md`.

**`present`** · `src/views/cards.ts:888-897` · function · ×2 files · ×2 uses

```ts
export function present(build: () => FactoryCard | FactoryCard[], fallback: string, keepPaths = false, sent: unknown[] = []): { card: FactoryCard; text: string }
```

The card `build` makes (the first of several: the others are its subjects, `tasks.wait`'s) and the agent's text of
them, scrubbed (`keepPaths`: see `scrub`). A build that throws is a quiet card titled `fallback`, and that its text.
The text leaves out the card's text and rows that are one of `sent` (the request or message the agent sent): the card
shows it to people, the agent holds it already.

**`proofCard`** · `src/views/cards.ts:402-417` · function · ×2 files · ×3 uses

```ts
export function proofCard(proof: ProofView, title: string, tone: CardTone = "quiet"): FactoryCard
```

A gate proof: id, state, branch and commit, each step; the failing step's tail as text.

**`scoutCard`** · `src/views/cards.ts:324-338` · function · ×2 files · ×4 uses

```ts
export function scoutCard(scout: ScoutView, title: string, tone: CardTone = "quiet"): FactoryCard
```

**`scoutEndTitle`** · `src/views/cards.ts:320-322` · function · ×2 files · ×2 uses

```ts
export function scoutEndTitle(scout: ScoutView): string
```

`scout <id> reported`, or how it ended.

**`taskCard`** · `src/views/cards.ts:99-125` · function · ×2 files · ×7 uses

```ts
export function taskCard(task: TaskView, title: string, tone: CardTone = "quiet", kind: CardKind = "task"): FactoryCard
```

**`waveCard`** · `src/views/cards.ts:274-316` · function · ×2 files · ×12 uses

```ts
export function waveCard(view: WaveView, title: string, tone: CardTone = "quiet", kind: CardKind = "wave"): FactoryCard
```

A wave: tag, id, stage, cost, progress, its tasks, every fact of its stage; the open findings.

**`waveState`** · `src/views/cards.ts:143-147` · function · ×2 files · ×2 uses

```ts
export function waveState(view: WaveView): string
```

**`AnswerShapes`** · `src/views/view-fixtures.ts:512` · type · ×1 files · ×1 uses

```ts
export type AnswerShapes
```

The shape file `answer-shapes.json`: one shape per action.

**`LISTED_WINDOW`** · `src/views/view-rows.ts:44` · constant · ×1 files · ×1 uses

```ts
export const LISTED_WINDOW: Window
```

The agents window of a listing without `all`: its waves' window.

**`MIN_WIDGET_LINES`** · `src/views/session-widget.ts:521` · constant · ×1 files · ×1 uses

```ts
export const MIN_WIDGET_LINES
```

The header line and one more.

**`SPINNER_FRAME_MS`** · `src/views/session-widget.ts:91` · constant · ×1 files · ×2 uses

```ts
export const SPINNER_FRAME_MS
```

Milliseconds a frame of `SPINNER` stays.

**`TreeWave`** · `src/views/view-rows.ts:41` · type · ×1 files · ×1 uses

```ts
export type TreeWave
```

A wave for the tree: its view with its agents and runs and when it began and ended.

**`WidgetCanvas`** · `src/views/session-widget.ts:146-151` · interface · ×1 files · ×1 uses

```ts
export interface WidgetCanvas
```

**`WidgetLine`** · `src/views/session-widget.ts:132-139` · interface · ×1 files · ×1 uses

```ts
export interface WidgetLine
```

**`WidgetState`** · `src/views/session-widget.ts:109-118` · interface · ×1 files · ×1 uses

```ts
export interface WidgetState
```

What the user set by mouse; the surface keeps one per Pi session.

**`WidgetTone`** · `src/views/session-widget.ts:21` · type · ×1 files · ×1 uses

```ts
export type WidgetTone
```

**`WidgetView`** · `src/views/session-widget.ts:140-145` · interface · ×1 files · ×1 uses

```ts
export interface WidgetView
```

**`agentTable`** · `src/views/view-rows.ts:550-558` · function · ×1 files · ×1 uses

```ts
export function agentTable(read: TreeInput, now: string): AgentTable
```

The agents of `input.window`: every agent of the listed waves, and each plan agent and agent outside a wave that is
active or started within the window before `now` (all of them for window `all`). `now`: ISO time.

**`answerSamples`** · `src/views/view-fixtures.ts:497-507` · function · ×1 files · ×1 uses

```ts
export function answerSamples(): AnswerSamples
```

One full answer of each published action, over one fixture brainstorm, plan, waves and workspaces.

**`architectDetail`** · `src/views/task-detail.ts:128-143` · function · ×1 files · ×1 uses

```ts
export function architectDetail(store: string, events: readonly ArchitectEvent[]): string
```

**`blockedTasksCard`** · `src/views/cards.ts:198-210` · function · ×1 files · ×1 uses

```ts
export function blockedTasksCard(tasks: readonly TaskView[], title: string): FactoryCard
```

Several tasks blocked by one cause (`failureExcerpt`'s first two lines of each): one card naming each and its log.

**`brainstormAnswer`** · `src/views/brainstorm-answer.ts:61-109` · function · ×1 files · ×1 uses

```ts
export async function brainstormAnswer(look: BrainstormLook): Promise<BrainstormAnswer>
```

**`cardsToRule`** · `src/views/session-widget.ts:41-61` · function · ×1 files · ×1 uses

```ts
export function cardsToRule(branch: Iterable<unknown>): number
```

The count of a session branch's cards waiting for a ruling: per subject the latest `factory-notice`, when its card's
tone is `attention` (a quiet contract, reviewer note or fix-task notice replaces none) and no `factory` tool result after it carries a decision card that answers that subject.

**`changeRow`** · `src/views/cards.ts:793-796` · function · ×1 files · ×1 uses

```ts
export function changeRow(change: ContractChange): CardRow
```

The row naming a changed part: added, removed or changed, by path and section.

**`clicked`** · `src/views/session-widget.ts:156-172` · function · ×1 files · ×2 uses

```ts
export function clicked(state: WidgetState, click: WidgetClick): WidgetState
```

The state after `click`; `detail` leaves it as it is.

**`contractCard`** · `src/views/cards.ts:801-808` · function · ×1 files · ×2 uses

```ts
export function contractCard(view: WaveView, name: string, changes: readonly ContractChange[], done: readonly string[]): FactoryCard
```

`contracts.apply` changed a contract the wave's done tasks worked by.

**`dragged`** · `src/views/session-widget.ts:543-546` · function · ×1 files · ×1 uses

```ts
export function dragged(state: WidgetState, from: { lines: number; screenY: number }, screenY: number, maxLines: number): WidgetState
```

The state while the upper edge is dragged to the screen row `screenY`; `from` is where the button went down.

**`factoryTree`** · `src/views/view-rows.ts:506-544` · function · ×1 files · ×1 uses

```ts
export function factoryTree(read: TreeInput, now: string): FactoryTree
```

`now`: ISO time, the end of everything still open.

**`failureExcerpt`** · `src/views/cards.ts:178-182` · function · ×1 files · ×1 uses

```ts
export function failureExcerpt(failure: string): string[]
```

The first lines of a task's failure (`<argv> (exit N)` and its output), at most `FAILURE_EXCERPT_LINES`: the failed
step, then the output from its first error line on (from its start when no line names one). Its first two lines are
the failure's cause (`notify.ts` groups blocks by them).

**`initialWidgetState`** · `src/views/session-widget.ts:121-123` · function · ×1 files · ×2 uses

```ts
export function initialWidgetState(): WidgetState
```

Depth `default`, nothing toggled, sorted by `started` ascending, height null, scroll 0.

**`insightsCard`** · `src/views/cards.ts:617-652` · function · ×1 files · ×1 uses

```ts
export function insightsCard(answer: Insights): FactoryCard
```

The `insights` answer for an agent: totals, a line per role, the outliers by role and metric and, over all waves, a line per landed plan.

**`listWaveAnswer`** · `src/views/wave-answers.ts:45-65` · function · ×1 files · ×1 uses

```ts
export async function listWaveAnswer(listing: WaveListing): Promise<WavesListAnswer>
```

`waves.list`'s answer.

**`noticeInputs`** · `src/views/tree-input.ts:84-106` · function · ×1 files · ×1 uses

```ts
export async function noticeInputs(
  origin: string,
  skip: { tasks?: ReadonlySet<string>; waves?: ReadonlySet<string>; peers?: ReadonlySet<string> } = {},
  repo: string | null = null,
): Promise<{ tasks: TaskView[]; waves: WaveLook[]; tree: TreeInput; settled: string[]; peers: { tasks: TaskView[]; waves: WaveFile[] } }>
```

What notifications (`notify.ts`) judge for the Pi session `origin` of the repository `repo` (null: none), and its
tree's input as `waves.list {origin}` builds it (`treeInput`). Its own work is what it started and declared, and the
origin-less plan waves of `repo` with their tasks (`reportsTo`). Only those records are read; the ids in `skip` not
even those (the notifier's finished, delivered ones).
- `tasks`, `waves`: the views of its tasks and the looks of its waves in `listWaves()`'s default scope, a wave with
  whether it builds stuck and its log
- `tree`: those looks; a final wave out of the scope comes as its kept fold. `settled`: the waves in `skip.waves` still
  in the scope, whose looks the caller keeps and adds to the tree
- `peers`: the other sessions' work on the repositories of its own, the tasks in `skip.peers` (final when read before) left out

**`orchestratorDetail`** · `src/views/task-detail.ts:101-109` · function · ×1 files · ×2 uses

```ts
export function orchestratorDetail(view: OrchestratorView): string
```

**`planAnswer`** · `src/views/plan-answer.ts:46-65` · function · ×1 files · ×1 uses

```ts
export async function planAnswer(store: string): Promise<PlanAnswer>
```

The plan's specifications with their state and every wave of the plan with its tasks, computed from the waves' logs.

**`planCard`** · `src/views/plan-card.ts:23-56` · function · ×1 files · ×1 uses

```ts
export async function planCard(store: string, scope: LandingScope): Promise<FactoryCard>
```

The plan's landing card for the supervisor; no wave tag or id.

**`planStageFields`** · `src/views/plan-answer.ts:22-24` · function · ×1 files · ×1 uses

```ts
export function planStageFields({ stage, landed, landingFailure, minorsWaves }: PlanState): PlanStageFields
```

**`planWaves`** · `src/views/plan-answer.ts:14-20` · function · ×1 files · ×1 uses

```ts
export async function planWaves(action: string, store: string): Promise<{ plan: PlanState; waves: WaveFile[] }>
```

The plan of the store `store` and its waves, oldest first; `not_found` when the store is no plan.

**`promotionCard`** · `src/views/cards.ts:453-457` · function · ×1 files · ×1 uses

```ts
export function promotionCard(promotion: Promotion): FactoryCard
```

A promotion just started.

**`regeneratedShapes`** · `src/views/view-fixtures.ts:543-551` · function · ×1 files · ×1 uses

```ts
export function regeneratedShapes(committed: AnswerShapes, fresh: AnswerShapes): AnswerShapes
```

The shape file after regenerating it from the samples' shapes (contract `answer-version`):
- Same version: the committed paths stay as they are, so a removed or retyped path keeps failing the check; new paths are added
- Raised version, or an action not committed yet: the samples' shape replaces the entry
- Lowered version: refused

**`releaseCard`** · `src/views/cards.ts:430-443` · function · ×1 files · ×1 uses

```ts
export function releaseCard(status: ReleaseStatus): FactoryCard
```

The release the factory runs against master: what waits, what runs, the last promotion.

**`reviewerDetail`** · `src/views/task-detail.ts:118-126` · function · ×1 files · ×1 uses

```ts
export function reviewerDetail(wave: Pick<WaveView, "tag" | "reviews"> & { taskReviews: readonly WaveTaskReview[] }): string
```

**`sampleShapes`** · `src/views/view-fixtures.ts:531-535` · function · ×1 files · ×1 uses

```ts
export function sampleShapes(samples: AnswerSamples): AnswerShapes
```

The shape of each published sample, as JSON carries it; a `workspaces.get` view carries no version of its own.

**`scrolled`** · `src/views/session-widget.ts:536-540` · function · ×1 files · ×1 uses

```ts
export function scrolled(state: WidgetState, delta: number, total: number): WidgetState
```

The state after the wheel moved `delta` lines over `total` lines.

**`servedSpecifications`** · `src/views/plan-answer.ts:34-37` · function · ×1 files · ×1 uses

```ts
export function servedSpecifications(declared: string[] | undefined, specifications: readonly { id: string }[]): string[]
```

The ids of `declared` that are specifications of the plan: an id removed from the brainstorm since serves none.

**`specificationState`** · `src/views/plan-answer.ts:40-43` · function · ×1 files · ×1 uses

```ts
export function specificationState(specification: PlanSpecification, waves: readonly { tag: string; cost: number | null; specifications: string[] }[]): SpecificationState
```

A wave counts whole in every specification it serves, so their costs need not add up to the plan's total.

**`taskDetail`** · `src/views/task-detail.ts:78-93` · function · ×1 files · ×1 uses

```ts
export function taskDetail(view: TaskView, entries: readonly TimelineEntry[], name?: string): string
```

**`taskNoticeCard`** · `src/views/cards.ts:190-195` · function · ×1 files · ×1 uses

```ts
export function taskNoticeCard(task: TaskView, title: string): FactoryCard
```

A task's notice: its card, a blocked one's failure cut to its first error lines and the file that holds it whole.

**`taskState`** · `src/views/cards.ts:89-91` · function · ×1 files · ×2 uses

```ts
export function taskState(task: TaskView): string
```

**`unreachableTasks`** · `src/views/cards.ts:128-141` · function · ×1 files · ×1 uses

```ts
export function unreachableTasks(tasks: WaveView["tasks"]): string[]
```

The pending tasks that never can start: a task they wait for, directly or through others, is cancelled.

**`waveDetail`** · `src/views/wave-answers.ts:21-31` · function · ×1 files · ×1 uses

```ts
export async function waveDetail(id: string)
```

`waves.get`'s answer: the wave's view with its contracts, feedback, task reviews and each task's request and files, its agents and what their numbers could not know.

**`waveNoticeCard`** · `src/views/cards.ts:245-271` · function · ×1 files · ×3 uses

```ts
export function waveNoticeCard(view: WaveView, title: string, tone: CardTone, changed?: ReadonlySet<string>): FactoryCard
```

A wave as a notice shows it: one status row (its tasks by state), only the tasks named by `changed` (their keys;
undefined: every started task), its scouts by id and state, and the facts of its stage. The whole view stays with
`waves.get` (`waveCard`).

**`waveTableCard`** · `src/views/cards.ts:566-591` · function · ×1 files · ×1 uses

```ts
export function waveTableCard(table: WaveTable): FactoryCard
```

A wave's table: one CSV line per agent, then the sums by role; the flow and the estimate note as rows.

**`widgetLines`** · `src/views/session-widget.ts:360-432` · function · ×1 files · ×1 uses

```ts
export function widgetLines(view: WidgetView, state: WidgetState, canvas: WidgetCanvas): WidgetLine[]
```

Every line of the widget, top to bottom. None when every group and the table have no rows and `rulings` is 0.

**`windowed`** · `src/views/session-widget.ts:529-533` · function · ×1 files · ×1 uses

```ts
export function windowed(lines: readonly WidgetLine[], state: Pick<WidgetState, "height" | "scroll">): WidgetLine[]
```

The lines drawn: all when `height` is null or holds them; else the first line, then `height - 1` lines from `1 + scroll` on.

**`workspaceCard`** · `src/views/cards.ts:359-379` · function · ×1 files · ×5 uses

```ts
export function workspaceCard(workspace: WorkspaceView, title: string): FactoryCard
```

A workspace: its branch and worktree, conflict, last land, review and idle expiry.

**`workspaceSyncCard`** · `src/views/cards.ts:389-399` · function · ×1 files · ×1 uses

```ts
export function workspaceSyncCard(sync: WorkspaceSync, id: string): FactoryCard
```

A workspace's sync: what merged, the conflict it left, the packages reinstalled.

**`workspacesCard`** · `src/views/cards.ts:382-386` · function · ×1 files · ×1 uses

```ts
export function workspacesCard({ workspaces }: WorkspacesListAnswer): FactoryCard
```

The workspaces that hold a worktree, one row each.
