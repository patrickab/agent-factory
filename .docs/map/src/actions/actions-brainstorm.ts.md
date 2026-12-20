# `src/actions/actions-brainstorm.ts`

Brainstorm namespace: brainstorm.get, brainstorm.call (as the user), brainstorm.open, and architect-turn notices.

`get` reads all logs and the relation graph (brainstormAnswer); `call` runs one add/edit/purge on a record via performUserCall as the calling session, so its records belong to that session, and then runs plan approval; `open` marks the calling session as a brainstorm session (creating the store) and resets its diff baseline to the current seqs. Only `open` has a view, so only it is offered to agents. Notice: a plan's latest ended architect turn goes to the session that caused it (done: quiet line with provides/consumes per specification; failed/interrupted: attention, needs answer, its error kept whole in the model's brief).

Consumes:
- src/plan/brainstorm.ts (lookBrainstorm, requireBrainstorm, markBrainstormSession)
- performUserCall from src/plan/plan-approval.ts
- brainstormAnswer from src/views/brainstorm-answer.ts
- BRAINSTORM_RECORDS from src/answers.ts
- lineNotice, notice from src/views/cards.ts

Provides:
- Actions brainstorm.get, brainstorm.call, brainstorm.open
- Notice builder for PlanView items (key architect:<plan>:<turn id>)

Invariants:
- brainstorm.get/call write or read under the user's name: no view, never offered to an agent
- brainstorm.call and brainstorm.open are refused (`invalid`) without a calling session

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`BRAINSTORM`](#interface-BRAINSTORM) | constant | ×1 | ×1 |  | `src/actions/actions-brainstorm.ts:49-138` |

<a id="interface-BRAINSTORM"></a>

**`BRAINSTORM`** · `src/actions/actions-brainstorm.ts:49-138` · constant · ×1 files · ×1 uses

```ts
export const BRAINSTORM
```
