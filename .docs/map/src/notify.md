# `src/notify`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                         | Description |
| -------------------------------------------- | --- |
| [`decisions.ts`](notify/decisions.ts.md)     | Reads which notice key a supervisor action answers, and keeps the per-session decisions log. |
| [`notice-look.ts`](notify/notice-look.ts.md) | `notices.pending`: claims what is due to a Pi session and answers with notices, retries, tree and watch info. |
| [`notified.ts`](notify/notified.ts.md)       | The exactly-once record of notice sendings (notified.jsonl) with compare-and-append claiming. |
| [`notify.ts`](notify/notify.ts.md)           | Pure rules for which notices a session is owed: wave, task, reviewer, peer, silence, folded notices and their keys. |

## Imports from

- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/plan/`](plan.md)
- [`src/task/`](task.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)

## Imported by

- [`src/actions/`](actions.md)
- [`src/pi/`](pi.md)
- [`src/scenarios/`](scenarios.md)
- [`src/views/`](views.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`Notice`](notify/notify.ts.md#interface-Notice) | type | ×9 | ×15 | `brief` is what the agent reads (the message's `content`): at most three lines, a question whole. `text` the whole… | `src/notify/notify.ts:32` |
| [`Cause`](notify/decisions.ts.md#interface-Cause) | type | ×2 | ×4 | What a decision answers: the notice key it settles, absent when it settles nothing open. | `src/notify/decisions.ts:25` |
| [`appendDecision`](notify/decisions.ts.md#interface-appendDecision) | function | ×2 | ×2 |  | `src/notify/decisions.ts:102-104` |
| [`scoutNoticeKey`](notify/notify.ts.md#interface-scoutNoticeKey) | function | ×2 | ×2 | The one key of a scout's report, whoever delivers it. | `src/notify/notify.ts:290-292` |
| [`waveCause`](notify/decisions.ts.md#interface-waveCause) | function | ×2 | ×5 | The cause of an action on wave `id`. `stages`: only a wave in one of them is settled (null: not a decision). | `src/notify/decisions.ts:66-71` |
| [`LookedItems`](notify/notify.ts.md#interface-LookedItems) | type | ×1 | ×1 | Items a look read, by the name of the namespace (or other reader) they are for. | `src/notify/notify.ts:41` |
| [`NamespaceNotices`](notify/notify.ts.md#interface-NamespaceNotices) | type | ×1 | ×1 | The notices of the namespaces' items, in the namespaces' order: handed in by the actions tier, which owns the… | `src/notify/notify.ts:44` |
| [`OnBehalf`](notify/decisions.ts.md#interface-OnBehalf) | type | ×1 | ×2 | A decision taken on the owner's behalf: what was decided, the option rejected, the record id it belongs to. | `src/notify/decisions.ts:28` |
| [`SeenSettings`](notify/notice-look.ts.md#interface-SeenSettings) | type | ×1 | ×1 | Each repository's stored settings as a session last saw them: JSON by key. | `src/notify/notice-look.ts:38` |
| [`claimNotices`](notify/notified.ts.md#interface-claimNotices) | function | ×1 | ×1 | Records a sending of each of `notices` whose key was sent `sent` times so far (0 when unset: a first delivery) and… | `src/notify/notified.ts:41-52` |
| [`contractCause`](notify/decisions.ts.md#interface-contractCause) | function | ×1 | ×1 | The latest rejection or block among the waves of `plan` that list the contract `name`. | `src/notify/decisions.ts:80-91` |
| [`lookNotices`](notify/notice-look.ts.md#interface-lookNotices) | function | ×1 | ×1 | `notices.pending`: what is due to a session claimed, with what the plugin draws and watches. | `src/notify/notice-look.ts:143-190` |
| [`orchestratorQuestionCause`](notify/decisions.ts.md#interface-orchestratorQuestionCause) | function | ×1 | ×1 | The cause of `waves.message` on wave `id`: the orchestrator's open question. | `src/notify/decisions.ts:74-77` |
| [`readDecisions`](notify/decisions.ts.md#interface-readDecisions) | function | ×1 | ×1 | The decisions of `origin` in the order they were taken; none without a log. | `src/notify/decisions.ts:107-116` |
| [`taskCause`](notify/decisions.ts.md#interface-taskCause) | function | ×1 | ×4 | The cause of an action on task `id`. `asked`: only a task in `waiting_answer` or `blocked` is settled (null: not a… | `src/notify/decisions.ts:57-63` |

**`Notice`** · `src/notify/notify.ts:32` · type · ×9 files · ×15 uses

```ts
export type Notice
```

`brief` is what the agent reads (the message's `content`): at most three lines, a question whole. `text` the whole
report as the agent's text and `card` the readable form (`cards.ts`): both for the transcript only, never the model's
context. `needsAnswer`: its task or wave needs attention as `tasks.wait` judges it.
`at` and `plan` (null: no plan): set by the wave and task notices only, a feature's notice is never folded.

**`Cause`** · `src/notify/decisions.ts:25` · type · ×2 files · ×4 uses

```ts
export type Cause
```

What a decision answers: the notice key it settles, absent when it settles nothing open.

**`appendDecision`** · `src/notify/decisions.ts:102-104` · function · ×2 files · ×2 uses

```ts
export async function appendDecision(origin: string, card: FactoryCard, onBehalf?: OnBehalf): Promise<void>
```

**`scoutNoticeKey`** · `src/notify/notify.ts:290-292` · function · ×2 files · ×2 uses

```ts
export function scoutNoticeKey(id: string): string
```

The one key of a scout's report, whoever delivers it.

**`waveCause`** · `src/notify/decisions.ts:66-71` · function · ×2 files · ×5 uses

```ts
export async function waveCause(id: string, stages?: readonly WaveStage[]): Promise<Cause | null>
```

The cause of an action on wave `id`. `stages`: only a wave in one of them is settled (null: not a decision).

**`LookedItems`** · `src/notify/notify.ts:41` · type · ×1 files · ×1 uses

```ts
export type LookedItems
```

Items a look read, by the name of the namespace (or other reader) they are for.

**`NamespaceNotices`** · `src/notify/notify.ts:44` · type · ×1 files · ×1 uses

```ts
export type NamespaceNotices
```

The notices of the namespaces' items, in the namespaces' order: handed in by the actions tier, which owns the namespaces.

**`OnBehalf`** · `src/notify/decisions.ts:28` · type · ×1 files · ×2 uses

```ts
export type OnBehalf
```

A decision taken on the owner's behalf: what was decided, the option rejected, the record id it belongs to.

**`SeenSettings`** · `src/notify/notice-look.ts:38` · type · ×1 files · ×1 uses

```ts
export type SeenSettings
```

Each repository's stored settings as a session last saw them: JSON by key.

**`claimNotices`** · `src/notify/notified.ts:41-52` · function · ×1 files · ×1 uses

```ts
export async function claimNotices<N extends Pick<Notice, "key" | "covers"> & { sent?: number }>(notices: readonly N[]): Promise<N[]>
```

Records a sending of each of `notices` whose key was sent `sent` times so far (0 when unset: a first delivery) and
answers them, in order; one sent meanwhile by another session is left out. A notice's `covers` are first sendings
claimed with its key: one of them sent already leaves the notice out.

**`contractCause`** · `src/notify/decisions.ts:80-91` · function · ×1 files · ×1 uses

```ts
export async function contractCause(plan: string, name: string): Promise<Cause>
```

The latest rejection or block among the waves of `plan` that list the contract `name`.

**`lookNotices`** · `src/notify/notice-look.ts:143-190` · function · ×1 files · ×1 uses

```ts
export async function lookNotices(request: LookRequest, namespaceNotices: NamespaceNotices): Promise<NoticeLook>
```

`notices.pending`: what is due to a session claimed, with what the plugin draws and watches.

**`orchestratorQuestionCause`** · `src/notify/decisions.ts:74-77` · function · ×1 files · ×1 uses

```ts
export async function orchestratorQuestionCause(id: string): Promise<Cause>
```

The cause of `waves.message` on wave `id`: the orchestrator's open question.

**`readDecisions`** · `src/notify/decisions.ts:107-116` · function · ×1 files · ×1 uses

```ts
export async function readDecisions(origin: string): Promise<DecisionEntry[]>
```

The decisions of `origin` in the order they were taken; none without a log.

**`taskCause`** · `src/notify/decisions.ts:57-63` · function · ×1 files · ×4 uses

```ts
export async function taskCause(id: string, asked = false): Promise<Cause | null>
```

The cause of an action on task `id`. `asked`: only a task in `waiting_answer` or `blocked` is settled (null: not a
decision). A wave's pending task (no record yet) answers its wave's notice.
