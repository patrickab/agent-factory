# `src/actions/actions-gates.ts`

gates.prove: run a branch's merge_gates in the background, plus notices of ended/interrupted proofs.

Calls proveBranch with the primary checkout, branch (default: the checked-out one) and origin. Notices key `proof:<id>:<event>` for a proof of a Pi session that ended or was interrupted: quiet line for passed/flaky, attention + needsAnswer for failing/interrupted.

Consumes:
- proveBranch, ProofView from src/wave/gates-prove.ts
- checkedOutBranch from src/base/git.ts
- proofCard, lineNotice, notice from src/views/cards.ts

Provides:
- Action gates.prove {repo, branch?}
- Notice builder for ProofView items

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`GATES`](#interface-GATES) | constant | ×1 | ×1 |  | `src/actions/actions-gates.ts:30-55` |

<a id="interface-GATES"></a>

**`GATES`** · `src/actions/actions-gates.ts:30-55` · constant · ×1 files · ×1 uses

```ts
export const GATES
```
