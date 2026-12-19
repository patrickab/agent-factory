# `src/actions/actions-decisions.ts`

The decisions namespace: lists a session's decisions and records ones the supervisor took on the owner's behalf.

decisions.list reads the given or calling session's log; decisions.record appends an on-behalf entry (contract decision-record) that gigachad-bot shows as "Decided for you". The namespace blurb carries the supervisor's escalation rule: answer and record every ask derivable from the owner's decisions; only the four escalation triggers go to the owner, asked by the supervisor itself through ask_decision.

Consumes:
- readDecisions, appendDecision, OnBehalf from src/notify/decisions.ts

Provides:
- Action decisions.list {origin?} -> {decisions: {at, card, onBehalf?}[]}
- Action decisions.record {what, alternative, about?} -> {recorded: OnBehalf}

Invariants:
- decisions.record has no `decides`: it settles no notice and the factory tool does not log it a second time
- what and alternative are one non-empty line each, else invalid; a blank about is dropped
- Both actions are refused (invalid) without a session (origin)

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`DECISIONS`](#interface-DECISIONS) | constant | ×1 | ×1 |  | `src/actions/actions-decisions.ts:36-81` |

<a id="interface-DECISIONS"></a>

**`DECISIONS`** · `src/actions/actions-decisions.ts:36-81` · constant · ×1 files · ×1 uses

```ts
export const DECISIONS
```
