# `src/notify/notify.ts`

Pure rules for which notices a session is owed: wave, task, reviewer, peer, silence, folded notices and their keys.

No I/O. Turns task views, wave views/events and namespace items into `Notice`s with stable keys (one key per event), decides which need an answer or start a turn, suppresses a wave's tasks outside `building`, routes orchestrated-wave questions/blocks to the orchestrator first, builds peer notes (merges moving a shared target, infra blocks, other sessions' contract changes), silence notices after 20 min, and folds informing notices older than the session's last turn into one line per plan. Each Notice carries a short `brief` for the model beside its full `text` and card for the transcript.

Consumes:
- views/cards.ts card builders and notice/lineNotice (which compute the brief)
- task-views needsAttention, wave-views waveNeedsAttention
- wave-record helpers (awaitsRuling, untoldMessages, milestoneEnded...)
- contracts.ts onlyAdds

Provides:
- Notice, NoticeWave, NamespaceNotices, LookedItems, OpenWork types
- pendingNotices, taskNotice, waveNotice, peerNotices, peerNote, foldedNotices, isFoldable
- orchestratorQuestionKey, scoutNoticeKey, openWork

Invariants:
- A key names one event: the same event never gets a second key, a new one always does
- Origin-less waves/tasks notify the `receiver` passed to pendingNotices
- Notice keys here are the ones decisions.ts answers
- Namespace notices come last, from a function handed in by the actions tier
- Questions (coder asks, orchestrator asks or passes on, handover to route, unread message to an orchestrator) keep their text whole in the brief
- A plan-landed notice's brief points to `plans.report plan=<store>`

## Directory

- [`src/notify/`](../notify.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-brainstorm.ts`](../actions/actions-brainstorm.ts.md)
- [`src/actions/actions-gates.ts`](../actions/actions-gates.ts.md)
- [`src/actions/actions-notices.ts`](../actions/actions-notices.ts.md)
- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/actions/actions-scouts.ts`](../actions/actions-scouts.ts.md)
- [`src/actions/namespaces.ts`](../actions/namespaces.ts.md)
- [`src/notify/decisions.ts`](decisions.ts.md)
- [`src/notify/notice-look.ts`](notice-look.ts.md)
- [`src/notify/notified.ts`](notified.ts.md)
- [`src/pi/notifier.ts`](../pi/notifier.ts.md)
- [`src/scenarios/scenario-kit.ts`](../scenarios/scenario-kit.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`Notice`](#interface-Notice) | type | ×11 | ×20 | `brief` is what the agent reads (the message's `content`): at most three lines, a question whole. `text` the whole… | `src/notify/notify.ts:28` |
| [`scoutNoticeKey`](#interface-scoutNoticeKey) | function | ×3 | ×4 | The one key of a scout's report, whoever delivers it. | `src/notify/notify.ts:216-218` |
| [`NamespaceNotices`](#interface-NamespaceNotices) | type | ×2 | ×2 | The notices of the namespaces' items, in the namespaces' order: handed in by the actions tier, which owns the… | `src/notify/notify.ts:37` |
| [`LookedItems`](#interface-LookedItems) | type | ×1 | ×1 | Items a look read, by the name of the namespace (or other reader) they are for. | `src/notify/notify.ts:34` |
| [`NoticeWave`](#interface-NoticeWave) | type | ×1 | ×2 | A wave as notifications judge it: its view and the kinds and times of its log's events. | `src/notify/notify.ts:31` |
| [`foldedNotices`](#interface-foldedNotices) | function | ×1 | ×1 | One quiet line per plan (null: no plan) for the `folded` notices: how many, the waves and tasks they concern, where the… | `src/notify/notify.ts:297-306` |
| [`isFoldable`](#interface-isFoldable) | function | ×1 | ×1 | Whether `notice` only informs of a state older than the session's last turn (`lastTurnAt`): it arrives folded. | `src/notify/notify.ts:285-289` |
| [`openWork`](#interface-openWork) | function | ×1 | ×1 |  | `src/notify/notify.ts:311-316` |
| [`orchestratorQuestionKey`](#interface-orchestratorQuestionKey) | function | ×1 | ×1 | The notice key of the orchestrator's last own question that no `message` event follows. | `src/notify/notify.ts:158-161` |
| [`peerNote`](#interface-peerNote) | function | ×1 | ×1 | One quiet line to `origin` about work it did not cause: it never starts a turn; the key holds the receiving session. | `src/notify/notify.ts:280-282` |
| [`peerNotices`](#interface-peerNotices) | function | ×1 | ×1 | What other sessions' work (`peers`: their tasks and wave files) did that `origin`'s `open` work on the same repository… | `src/notify/notify.ts:323-348` |
| [`pendingNotices`](#interface-pendingNotices) | function | ×1 | ×1 | The notices of the events in `tasks`, `waves` and the items of the namespaces (`looked`, by namespace name: `scouts`,… | `src/notify/notify.ts:226-277` |
| [`taskNotice`](#interface-taskNotice) | function | ×1 | ×1 |  | `src/notify/notify.ts:56-63` |
| [`waveNotice`](#interface-waveNotice) | function | ×1 | ×1 |  | `src/notify/notify.ts:73-107` |
| [`OpenWork`](#interface-OpenWork) | type | ×0 | ×0 | A session's open work: each unfinished task's and wave's repository, target branch and start. | `src/notify/notify.ts:309` |

<a id="interface-Notice"></a>

**`Notice`** · `src/notify/notify.ts:28` · type · ×11 files · ×20 uses

```ts
export type Notice
```

`brief` is what the agent reads (the message's `content`): at most three lines, a question whole. `text` the whole
report as the agent's text and `card` the readable form (`cards.ts`): both for the transcript only, never the model's
context. `needsAnswer`: its task or wave needs attention as `tasks.wait` judges it.
`at` and `plan` (null: no plan): set by the wave and task notices only, a feature's notice is never folded.

<a id="interface-scoutNoticeKey"></a>

**`scoutNoticeKey`** · `src/notify/notify.ts:216-218` · function · ×3 files · ×4 uses

```ts
export function scoutNoticeKey(id: string): string
```

The one key of a scout's report, whoever delivers it.

<a id="interface-NamespaceNotices"></a>

**`NamespaceNotices`** · `src/notify/notify.ts:37` · type · ×2 files · ×2 uses

```ts
export type NamespaceNotices
```

The notices of the namespaces' items, in the namespaces' order: handed in by the actions tier, which owns the namespaces.

<a id="interface-LookedItems"></a>

**`LookedItems`** · `src/notify/notify.ts:34` · type · ×1 files · ×1 uses

```ts
export type LookedItems
```

Items a look read, by the name of the namespace (or other reader) they are for.

<a id="interface-NoticeWave"></a>

**`NoticeWave`** · `src/notify/notify.ts:31` · type · ×1 files · ×2 uses

```ts
export type NoticeWave
```

A wave as notifications judge it: its view and the kinds and times of its log's events.

<a id="interface-foldedNotices"></a>

**`foldedNotices`** · `src/notify/notify.ts:297-306` · function · ×1 files · ×1 uses

```ts
export function foldedNotices(origin: string, folded: readonly Notice[]): Notice[]
```

One quiet line per plan (null: no plan) for the `folded` notices: how many, the waves and tasks they concern, where the details are.

<a id="interface-isFoldable"></a>

**`isFoldable`** · `src/notify/notify.ts:285-289` · function · ×1 files · ×1 uses

```ts
export function isFoldable(notice: Notice, lastTurnAt: string | null): boolean
```

Whether `notice` only informs of a state older than the session's last turn (`lastTurnAt`): it arrives folded.

<a id="interface-openWork"></a>

**`openWork`** · `src/notify/notify.ts:311-316` · function · ×1 files · ×1 uses

```ts
export function openWork(tasks: readonly TaskView[], waves: readonly NoticeWave[]): OpenWork
```

<a id="interface-orchestratorQuestionKey"></a>

**`orchestratorQuestionKey`** · `src/notify/notify.ts:158-161` · function · ×1 files · ×1 uses

```ts
export function orchestratorQuestionKey(waveId: string, events: readonly { kind: string }[]): string | undefined
```

The notice key of the orchestrator's last own question that no `message` event follows.

<a id="interface-peerNote"></a>

**`peerNote`** · `src/notify/notify.ts:280-282` · function · ×1 files · ×1 uses

```ts
export function peerNote(origin: string, event: string, line: string): Notice
```

One quiet line to `origin` about work it did not cause: it never starts a turn; the key holds the receiving session.

<a id="interface-peerNotices"></a>

**`peerNotices`** · `src/notify/notify.ts:323-348` · function · ×1 files · ×1 uses

```ts
export function peerNotices(origin: string, open: OpenWork, waves: readonly NoticeWave[], peers: { tasks: readonly TaskView[]; waves: readonly WaveFile[] }): Notice[]
```

What other sessions' work (`peers`: their tasks and wave files) did that `origin`'s `open` work on the same
repository should know: a merge into a branch its work targets (after that work began), another session's wave
blocked by `infra`, a contract of its `waves` changed by another session's `contracts.apply`.

<a id="interface-pendingNotices"></a>

**`pendingNotices`** · `src/notify/notify.ts:226-277` · function · ×1 files · ×1 uses

```ts
export function pendingNotices(
  tasks: readonly TaskView[],
  waves: readonly NoticeWave[],
  looked: LookedItems = {},
  receiver: string | null = null,
  namespaceNotices: NamespaceNotices = () => [],
): Notice[]
```

The notices of the events in `tasks`, `waves` and the items of the namespaces (`looked`, by namespace name: `scouts`,
`gates` the gate proofs, `plans` the ended `hooks.after_land` runs, `landedPlans` the stores of plans that landed: their failed-landing notes need no answer), delivered or not: waves first, then tasks, then
each namespace's by `namespaceNotices` (none without it).
`receiver`: the session the notices of origin-less waves and tasks go to (a plan's, contract supervisor-notice-routing); null: they go to nobody.

<a id="interface-taskNotice"></a>

**`taskNotice`** · `src/notify/notify.ts:56-63` · function · ×1 files · ×1 uses

```ts
export function taskNotice(task: TaskView, origin: string): Notice | null
```

<a id="interface-waveNotice"></a>

**`waveNotice`** · `src/notify/notify.ts:73-107` · function · ×1 files · ×1 uses

```ts
export function waveNotice({ view, events }: NoticeWave, origin: string, interruptedTasks: readonly TaskView[] = [], endedMilestone: readonly WaveView[] = []): Notice | null
```

<a id="interface-OpenWork"></a>

**`OpenWork`** · `src/notify/notify.ts:309` · type · ×0 files · ×0 uses

```ts
export type OpenWork
```

A session's open work: each unfinished task's and wave's repository, target branch and start.
