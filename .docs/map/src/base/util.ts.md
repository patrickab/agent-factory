# `src/base/util.ts`

Shared small helpers: FactoryError, error/text/unit formatters, usage sums, byId lookup, path scrubbing.

The factory's helper module: `FactoryError` (codes invalid/not_found/busy/refused/failed), `checked` schema-error formatter, `errorText`, `isRecord`, `outputTail`, cents/dollars/duration/short-id/plural/title splitting, `Usage` sums (`addUsage`, `NO_USAGE`, `cacheHitRate`, `piUsage`), `byId` prefix lookup, `withoutPaths`, `readJsonl`, `fileStamp`. Re-exports memory-store's `ifMissing`, `isBusy`, `jsonLines`, `writeAtomic`.

Consumes:
- memory-store
- pi-schema Validator
- answers.ts Usage

Provides:
- FactoryError, FactoryErrorCode, FactoryErrorDetail, checked, errorText, isRecord, outputTail
- toCents, duration, oneLine, plural, splitTitle, short, kiloTokens, dollars
- NO_USAGE, addUsage, cacheHitRate, piUsage, byId, nonEmpty, withoutPaths, readJsonl, fileStamp
- ifMissing, isBusy, jsonLines, writeAtomic (re-exports)

Invariants:
- Imports only node:, memory-store and pi-schema (and answers.ts types) so every module may import it
- short() is the first 8 characters of an id
- byId: exact match first, else unique prefix; empty is invalid, none not_found, several invalid

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)

## Imported by

- [`scripts/backfill-wave-tables.ts`](../../scripts/backfill-wave-tables.ts.md)
- [`scripts/migrate-repo-settings.ts`](../../scripts/migrate-repo-settings.ts.md)
- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-brainstorm.ts`](../actions/actions-brainstorm.ts.md)
- [`src/actions/actions-contexts.ts`](../actions/actions-contexts.ts.md)
- [`src/actions/actions-contracts.ts`](../actions/actions-contracts.ts.md)
- [`src/actions/actions-decisions.ts`](../actions/actions-decisions.ts.md)
- [`src/actions/actions-gates.ts`](../actions/actions-gates.ts.md)
- [`src/actions/actions-grants.ts`](../actions/actions-grants.ts.md)
- [`src/actions/actions-help.ts`](../actions/actions-help.ts.md)
- [`src/actions/actions-map.ts`](../actions/actions-map.ts.md)
- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/actions/actions-scouts.ts`](../actions/actions-scouts.ts.md)
- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/actions/actions-workspaces.ts`](../actions/actions-workspaces.ts.md)
- [`src/actions/factory-tool.ts`](../actions/factory-tool.ts.md)
- [`src/actions/namespaces.ts`](../actions/namespaces.ts.md)
- [`src/agent-call.ts`](../agent-call.ts.md)
- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/context-map.ts`](../agents/context-map.ts.md)
- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/agents/session-figures.ts`](../agents/session-figures.ts.md)
- [`src/agents/thread-transcript.ts`](../agents/thread-transcript.ts.md)
- [`src/agents/tool-server-runner.ts`](../agents/tool-server-runner.ts.md)
- [`src/agents/tool-server.ts`](../agents/tool-server.ts.md)
- [`src/base/config.ts`](config.ts.md)
- [`src/base/engine.ts`](engine.ts.md)
- [`src/base/git.ts`](git.ts.md)
- [`src/base/job.ts`](job.ts.md)
- [`src/base/models.ts`](models.ts.md)
- [`src/base/run-facts.ts`](run-facts.ts.md)
- [`src/base/session-move.ts`](session-move.ts.md)
- [`src/base/settings.ts`](settings.ts.md)
- [`src/base/store.ts`](store.ts.md)
- [`src/cli.ts`](../cli.ts.md)
- [`src/core.ts`](../core.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/brainstorm-session.ts`](../pi/brainstorm-session.ts.md)
- [`src/pi/cards-tui.ts`](../pi/cards-tui.ts.md)
- [`src/pi/defaults-command.ts`](../pi/defaults-command.ts.md)
- [`src/pi/feedback-tool.ts`](../pi/feedback-tool.ts.md)
- [`src/pi/notifier.ts`](../pi/notifier.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/scout-tool.ts`](../pi/scout-tool.ts.md)
- [`src/pi/supervisor-session.ts`](../pi/supervisor-session.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/pi/tool.ts`](../pi/tool.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/plan/brainstorm-graph.ts`](../plan/brainstorm-graph.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/plan/feedback.ts`](../plan/feedback.ts.md)
- [`src/plan/owner-notes.ts`](../plan/owner-notes.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-points.ts`](../plan/plan-points.ts.md)
- [`src/plan/plan-stage.ts`](../plan/plan-stage.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](../pool/pi-slot-host-runner.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/pool/pool.ts`](../pool/pool.ts.md)
- [`src/release.ts`](../release.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/commit-writer.ts`](../task/commit-writer.ts.md)
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/task/output-limits.ts`](../task/output-limits.ts.md)
- [`src/task/pipeline.ts`](../task/pipeline.ts.md)
- [`src/task/review-browser.ts`](../task/review-browser.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/task-steps.ts`](../task/task-steps.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/task/tool-outbox.ts`](../task/tool-outbox.ts.md)
- [`src/task/worktree-sync.ts`](../task/worktree-sync.ts.md)
- [`src/views/agent-view.ts`](../views/agent-view.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/plan-answer.ts`](../views/plan-answer.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/views/session-widget.ts`](../views/session-widget.ts.md)
- [`src/views/task-detail.ts`](../views/task-detail.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/review-preview.ts`](../wave/review-preview.ts.md)
- [`src/wave/scout-caller.ts`](../wave/scout-caller.ts.md)
- [`src/wave/wave-build.ts`](../wave/wave-build.ts.md)
- [`src/wave/wave-cancel.ts`](../wave/wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-fixes.ts`](../wave/wave-fixes.ts.md)
- [`src/wave/wave-kept.ts`](../wave/wave-kept.ts.md)
- [`src/wave/wave-message.ts`](../wave/wave-message.ts.md)
- [`src/wave/wave-process.ts`](../wave/wave-process.ts.md)
- [`src/wave/wave-proof-gate.ts`](../wave/wave-proof-gate.ts.md)
- [`src/wave/wave-queue.ts`](../wave/wave-queue.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-remove.ts`](../wave/wave-remove.ts.md)
- [`src/wave/wave-retry.ts`](../wave/wave-retry.ts.md)
- [`src/wave/wave-review.ts`](../wave/wave-review.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-task-start.ts`](../wave/wave-task-start.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-tasks.ts`](../wave/wave-tasks.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)
- [`src/wave/wave-wait.ts`](../wave/wave-wait.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)
- [`src/workspace/workspace-review.ts`](../workspace/workspace-review.ts.md)
- [`src/workspace/workspace-sync.ts`](../workspace/workspace-sync.ts.md)
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`FactoryError`](#interface-FactoryError) | class | ×82 | ×284 | One sentence with a code (`core.ts` names them). | `src/base/util.ts:31-40` |
| [`errorText`](#interface-errorText) | function | ×51 | ×124 |  | `src/base/util.ts:52-54` |
| [`short`](#interface-short) | function | ×35 | ×158 | An id as the views show it: its first 8 characters. | `src/base/util.ts:95-97` |
| [`writeAtomic`](#interface-writeAtomic) | re-export | ×26 | ×32 |  | `src/base/util.ts:14` |
| [`ifMissing`](#interface-ifMissing) | re-export | ×23 | ×48 |  | `src/base/util.ts:14` |
| [`isRecord`](#interface-isRecord) | function | ×22 | ×57 |  | `src/base/util.ts:56-58` |
| [`oneLine`](#interface-oneLine) | function | ×15 | ×29 | One line: each newline with the whitespace around it becomes one space (git output in an error). | `src/base/util.ts:77-79` |
| [`nonEmpty`](#interface-nonEmpty) | function | ×12 | ×22 |  | `src/base/util.ts:151-153` |
| [`outputTail`](#interface-outputTail) | function | ×12 | ×21 | The trimmed end of a command's output, `"killed"` when it printed nothing. | `src/base/util.ts:61-63` |
| [`isBusy`](#interface-isBusy) | re-export | ×10 | ×11 |  | `src/base/util.ts:14` |
| [`plural`](#interface-plural) | function | ×10 | ×40 |  | `src/base/util.ts:81-83` |
| [`NO_USAGE`](#interface-NO_USAGE) | constant | ×7 | ×10 |  | `src/base/util.ts:114` |
| [`addUsage`](#interface-addUsage) | function | ×7 | ×9 | `a` plus `b`, null when both are. | `src/base/util.ts:117` |
| [`dollars`](#interface-dollars) | function | ×6 | ×28 | `$2.10`; `?` for an unknown cost. | `src/base/util.ts:105-107` |
| [`FactoryErrorCode`](#interface-FactoryErrorCode) | type | ×5 | ×5 |  | `src/base/util.ts:25` |
| [`byId`](#interface-byId) | function | ×5 | ×6 | The item whose id is `id` or starts with it; an empty id is `invalid`, none `not_found`, several `invalid`. | `src/base/util.ts:140-149` |
| [`cacheHitRate`](#interface-cacheHitRate) | function | ×5 | ×5 | Cache reads over all input tokens (input + cacheRead + cacheWrite), 0..1; null without input tokens. | `src/base/util.ts:126-130` |
| [`kiloTokens`](#interface-kiloTokens) | function | ×5 | ×11 | `115k`. | `src/base/util.ts:100-102` |
| [`piUsage`](#interface-piUsage) | function | ×5 | ×5 | Pi's `usage` of one assistant message, a field it left out counted 0; null without one. | `src/base/util.ts:133-137` |
| [`readJsonl`](#interface-readJsonl) | function | ×5 | ×9 | `jsonLines` of the file `path`; none when it does not exist. | `src/base/util.ts:110-112` |
| [`duration`](#interface-duration) | function | ×4 | ×23 | Milliseconds as whole minutes, rounded: `41m`, `1h06m`. | `src/base/util.ts:71-74` |
| [`jsonLines`](#interface-jsonLines) | re-export | ×4 | ×5 |  | `src/base/util.ts:14` |
| [`FactoryErrorDetail`](#interface-FactoryErrorDetail) | type | ×2 | ×1 | `{force: true}`: a refused `tasks.remove` that `force: true` would carry out. | `src/base/util.ts:28` |
| [`checked`](#interface-checked) | function | ×2 | ×2 | `value` when `validator` accepts it, else `invalid`: `&lt;name>: &lt;field> &lt;why>; ...`, the field a dotted JSON Pointer… | `src/base/util.ts:46-50` |
| [`splitTitle`](#interface-splitTitle) | function | ×2 | ×4 | A title split at its conventional prefix; no prefix leaves `prefix` empty. | `src/base/util.ts:89-92` |
| [`toCents`](#interface-toCents) | function | ×2 | ×6 | A cost in dollars as whole cents, the unit of `FactoryCard.cost`; undefined while unknown. | `src/base/util.ts:66-68` |
| [`withoutPaths`](#interface-withoutPaths) | function | ×2 | ×2 | Every absolute path in free text as `&lt;path>` (one rule for the agent view and a wave's stage details). | `src/base/util.ts:156-158` |
| [`ERROR_TAIL_CHARS`](#interface-ERROR_TAIL_CHARS) | constant | ×1 | ×1 | How much of a failed command's output an error message keeps. | `src/base/util.ts:23` |
| [`fileStamp`](#interface-fileStamp) | function | ×1 | ×4 | What changes when a file is written: size and mtime; null when it is gone. | `src/base/util.ts:17-20` |

<a id="interface-FactoryError"></a>

**`FactoryError`** · `src/base/util.ts:31-40` · class · ×82 files · ×284 uses

```ts
export class FactoryError extends Error
```

One sentence with a code (`core.ts` names them).

<a id="interface-errorText"></a>

**`errorText`** · `src/base/util.ts:52-54` · function · ×51 files · ×124 uses

```ts
export function errorText(error: unknown): string
```

<a id="interface-short"></a>

**`short`** · `src/base/util.ts:95-97` · function · ×35 files · ×158 uses

```ts
export function short(id: string | null | undefined): string
```

An id as the views show it: its first 8 characters.

<a id="interface-writeAtomic"></a>

**`writeAtomic`** · `src/base/util.ts:14` · re-export · ×26 files · ×32 uses

<a id="interface-ifMissing"></a>

**`ifMissing`** · `src/base/util.ts:14` · re-export · ×23 files · ×48 uses

<a id="interface-isRecord"></a>

**`isRecord`** · `src/base/util.ts:56-58` · function · ×22 files · ×57 uses

```ts
export function isRecord(value: unknown): value is Record<string, unknown>
```

<a id="interface-oneLine"></a>

**`oneLine`** · `src/base/util.ts:77-79` · function · ×15 files · ×29 uses

```ts
export function oneLine(text: string): string
```

One line: each newline with the whitespace around it becomes one space (git output in an error).

<a id="interface-nonEmpty"></a>

**`nonEmpty`** · `src/base/util.ts:151-153` · function · ×12 files · ×22 uses

```ts
export function nonEmpty(value: unknown): string | undefined
```

<a id="interface-outputTail"></a>

**`outputTail`** · `src/base/util.ts:61-63` · function · ×12 files · ×21 uses

```ts
export function outputTail(output: string, chars: number = ERROR_TAIL_CHARS): string
```

The trimmed end of a command's output, `"killed"` when it printed nothing.

<a id="interface-isBusy"></a>

**`isBusy`** · `src/base/util.ts:14` · re-export · ×10 files · ×11 uses

<a id="interface-plural"></a>

**`plural`** · `src/base/util.ts:81-83` · function · ×10 files · ×40 uses

```ts
export function plural(count: number, word: string): string
```

<a id="interface-NO_USAGE"></a>

**`NO_USAGE`** · `src/base/util.ts:114` · constant · ×7 files · ×10 uses

```ts
export const NO_USAGE: Usage
```

<a id="interface-addUsage"></a>

**`addUsage`** · `src/base/util.ts:117` · function · ×7 files · ×9 uses

```ts
export function addUsage(a: Usage, b: Usage | null): Usage
```

`a` plus `b`, null when both are.

<a id="interface-dollars"></a>

**`dollars`** · `src/base/util.ts:105-107` · function · ×6 files · ×28 uses

```ts
export function dollars(cost: number | null): string
```

`$2.10`; `?` for an unknown cost.

<a id="interface-FactoryErrorCode"></a>

**`FactoryErrorCode`** · `src/base/util.ts:25` · type · ×5 files · ×5 uses

```ts
export type FactoryErrorCode
```

<a id="interface-byId"></a>

**`byId`** · `src/base/util.ts:140-149` · function · ×5 files · ×6 uses

```ts
export function byId<T>(items: readonly T[], idOf: (item: T) => string, id: unknown, noun: string): T
```

The item whose id is `id` or starts with it; an empty id is `invalid`, none `not_found`, several `invalid`.

<a id="interface-cacheHitRate"></a>

**`cacheHitRate`** · `src/base/util.ts:126-130` · function · ×5 files · ×5 uses

```ts
export function cacheHitRate(usage: Usage | null): number | null
```

Cache reads over all input tokens (input + cacheRead + cacheWrite), 0..1; null without input tokens.

<a id="interface-kiloTokens"></a>

**`kiloTokens`** · `src/base/util.ts:100-102` · function · ×5 files · ×11 uses

```ts
export function kiloTokens(tokens: number): string
```

`115k`.

<a id="interface-piUsage"></a>

**`piUsage`** · `src/base/util.ts:133-137` · function · ×5 files · ×5 uses

```ts
export function piUsage(raw: unknown): Usage | null
```

Pi's `usage` of one assistant message, a field it left out counted 0; null without one.

<a id="interface-readJsonl"></a>

**`readJsonl`** · `src/base/util.ts:110-112` · function · ×5 files · ×9 uses

```ts
export async function readJsonl<T = Record<string, unknown>>(path: string): Promise<T[]>
```

`jsonLines` of the file `path`; none when it does not exist.

<a id="interface-duration"></a>

**`duration`** · `src/base/util.ts:71-74` · function · ×4 files · ×23 uses

```ts
export function duration(ms: number): string
```

Milliseconds as whole minutes, rounded: `41m`, `1h06m`.

<a id="interface-jsonLines"></a>

**`jsonLines`** · `src/base/util.ts:14` · re-export · ×4 files · ×5 uses

<a id="interface-FactoryErrorDetail"></a>

**`FactoryErrorDetail`** · `src/base/util.ts:28` · type · ×2 files · ×1 uses

```ts
export type FactoryErrorDetail
```

`{force: true}`: a refused `tasks.remove` that `force: true` would carry out.

<a id="interface-checked"></a>

**`checked`** · `src/base/util.ts:46-50` · function · ×2 files · ×2 uses

```ts
export function checked<T>(validator: Validator<T>, value: unknown, name: string): T
```

`value` when `validator` accepts it, else `invalid`: `<name>: <field> <why>; ...`, the field a dotted JSON Pointer
(`/tasks/0/key` reads `tasks.0.key`), the root `params`.

<a id="interface-splitTitle"></a>

**`splitTitle`** · `src/base/util.ts:89-92` · function · ×2 files · ×4 uses

```ts
export function splitTitle(title: string): { prefix: string; text: string }
```

A title split at its conventional prefix; no prefix leaves `prefix` empty.

<a id="interface-toCents"></a>

**`toCents`** · `src/base/util.ts:66-68` · function · ×2 files · ×6 uses

```ts
export function toCents(dollars: number | null | undefined): number | undefined
```

A cost in dollars as whole cents, the unit of `FactoryCard.cost`; undefined while unknown.

<a id="interface-withoutPaths"></a>

**`withoutPaths`** · `src/base/util.ts:156-158` · function · ×2 files · ×2 uses

```ts
export function withoutPaths(text: string): string
```

Every absolute path in free text as `<path>` (one rule for the agent view and a wave's stage details).

<a id="interface-ERROR_TAIL_CHARS"></a>

**`ERROR_TAIL_CHARS`** · `src/base/util.ts:23` · constant · ×1 files · ×1 uses

```ts
export const ERROR_TAIL_CHARS
```

How much of a failed command's output an error message keeps.

<a id="interface-fileStamp"></a>

**`fileStamp`** · `src/base/util.ts:17-20` · function · ×1 files · ×4 uses

```ts
export function fileStamp(path: string): string | null
```

What changes when a file is written: size and mtime; null when it is gone.
