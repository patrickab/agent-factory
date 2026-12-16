# `src/plan/brainstorm.ts`

A repository's brainstorm: seven memory-store Logs, their role schemas, session marks and `from` checks.

One store `<repo dir>/brainstorm` holds seven Logs (idea, question, decision, plan, specification, point, feedback) under `<memoryStoreRoot>/<store>/run/*.jsonl`, shared by every session of the repository. `LinkedLog` checks before any add/edit that each `from` id names a live record of this brainstorm. Defines the `user` and `supervisor` role schemas, `openBrainstorm`/`findBrainstorm`/`requireBrainstorm` (cached per repo), session marks (`<factoryHome>/brainstorm-sessions/<origin>.json`, `{repo, store, seqs}`), `lookBrainstorm`, priority ordering and `fromParam` (a task's `from` must be live ideas or decisions).

Consumes:
- memory-store Log, record, schema, Role
- answers.ts BRAINSTORM_RECORDS, FEEDBACK_KINDS
- store.ts memoryStoreRoot
- settings.ts factoryHome

Provides:
- Brainstorm, BrainstormMark, BrainstormRoleName, PointKind, POINT_KINDS
- openBrainstorm, findBrainstorm, requireBrainstorm, brainstormStore, lookBrainstorm, sessionBrainstormLook
- markBrainstormSession (writes the mark with each log's last seq as baseline; also serves brainstorm.open), brainstormSession, latestBrainstormSession, itemsByPriority, fromParam

Invariants:
- `from` is the only link: every from id is checked live when written; a question is answered while a live decision's from names it (derived in brainstorm-graph.ts, never kept by hand)
- `factory_plans` on a plan record is not user-editable: only the approval writes it
- Role tables live here because they name this repository's Logs
- A specification's `estimate` (the supervisor's free-text estimate) is optional: items written before the field lack it, and memory-store's read path does not check fields, so older releases still read items carrying it
- A mark's `seqs` is optional: marks written before baselines existed lack it and readers treat that as legacy

State:
- module-level Map of Brainstorm objects by repo path

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`scripts/waves-list-sample.ts`](../../scripts/waves-list-sample.ts.md)
- [`src/actions/actions-brainstorm.ts`](../actions/actions-brainstorm.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/pi/brainstorm-session.ts`](../pi/brainstorm-session.ts.md)
- [`src/plan/feedback.ts`](feedback.ts.md)
- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/plan/plan-points.ts`](plan-points.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`Brainstorm`](#interface-Brainstorm) | type | ×6 | ×15 |  | `src/plan/brainstorm.ts:150-165` |
| [`findBrainstorm`](#interface-findBrainstorm) | function | ×2 | ×2 | The brainstorm of `repo`, or null when it has no brainstorm store. | `src/plan/brainstorm.ts:223-225` |
| [`lookBrainstorm`](#interface-lookBrainstorm) | function | ×2 | ×2 | Every log of the brainstorm as the user sees it. | `src/plan/brainstorm.ts:288-292` |
| [`markBrainstormSession`](#interface-markBrainstormSession) | function | ×2 | ×2 | Make `origin` a factory session of the brainstorm of `repo`, with each log's last seq as its baseline; a later call… | `src/plan/brainstorm.ts:244-250` |
| [`openBrainstorm`](#interface-openBrainstorm) | function | ×2 | ×3 | The brainstorm of `repo` (its primary checkout), its store created when missing. | `src/plan/brainstorm.ts:217-220` |
| [`requireBrainstorm`](#interface-requireBrainstorm) | function | ×2 | ×2 | The brainstorm of `repo`; `not_found` when it has no brainstorm store. | `src/plan/brainstorm.ts:228-232` |
| [`BrainstormRoleName`](#interface-BrainstormRoleName) | type | ×1 | ×1 |  | `src/plan/brainstorm.ts:108` |
| [`PointKind`](#interface-PointKind) | type | ×1 | ×1 |  | `src/plan/brainstorm.ts:82` |
| [`brainstormSession`](#interface-brainstormSession) | function | ×1 | ×2 | The brainstorm `origin` opened, null for an ordinary session. | `src/plan/brainstorm.ts:253-261` |
| [`fromParam`](#interface-fromParam) | function | ×1 | ×1 | The checked `from` ids: each a live idea or decision of the brainstorm the caller's session has open (else the task… | `src/plan/brainstorm.ts:303-315` |
| [`latestBrainstormSession`](#interface-latestBrainstormSession) | function | ×1 | ×1 | The session that last opened the brainstorm of `repo` (the newest mark), null when none did. | `src/plan/brainstorm.ts:264-272` |
| [`sessionBrainstormLook`](#interface-sessionBrainstormLook) | function | ×1 | ×1 | The brainstorm of the session's mark; null for an ordinary session or a brainstorm without store (never creates one). | `src/plan/brainstorm.ts:295-300` |
| [`BrainstormMark`](#interface-BrainstormMark) | type | ×0 | ×0 | `seqs`: each log's last seq when the session opened the brainstorm; absent in marks written before it was stored. | `src/plan/brainstorm.ts:235` |
| [`POINT_KINDS`](#interface-POINT_KINDS) | constant | ×0 | ×0 |  | `src/plan/brainstorm.ts:81` |
| [`brainstormStore`](#interface-brainstormStore) | function | ×0 | ×0 |  | `src/plan/brainstorm.ts:179-181` |
| [`itemsByPriority`](#interface-itemsByPriority) | function | ×0 | ×0 | The log's live items, highest priority first (stable, so equal priorities keep add order). | `src/plan/brainstorm.ts:275-281` |

<a id="interface-Brainstorm"></a>

**`Brainstorm`** · `src/plan/brainstorm.ts:150-165` · type · ×6 files · ×15 uses

```ts
export type Brainstorm
```

<a id="interface-findBrainstorm"></a>

**`findBrainstorm`** · `src/plan/brainstorm.ts:223-225` · function · ×2 files · ×2 uses

```ts
export function findBrainstorm(repo: string): Brainstorm | null
```

The brainstorm of `repo`, or null when it has no brainstorm store.

<a id="interface-lookBrainstorm"></a>

**`lookBrainstorm`** · `src/plan/brainstorm.ts:288-292` · function · ×2 files · ×2 uses

```ts
export async function lookBrainstorm(brainstorm: Brainstorm): Promise<BrainstormLook>
```

Every log of the brainstorm as the user sees it.

<a id="interface-markBrainstormSession"></a>

**`markBrainstormSession`** · `src/plan/brainstorm.ts:244-250` · function · ×2 files · ×2 uses

```ts
export async function markBrainstormSession(origin: string, repo: string): Promise<BrainstormMark & { seqs: Record<BrainstormRecordName, number> }>
```

Make `origin` a factory session of the brainstorm of `repo`, with each log's last seq as its baseline; a later call overwrites: a session works with the brainstorm it opened last.

<a id="interface-openBrainstorm"></a>

**`openBrainstorm`** · `src/plan/brainstorm.ts:217-220` · function · ×2 files · ×3 uses

```ts
export async function openBrainstorm(repo: string): Promise<Brainstorm>
```

The brainstorm of `repo` (its primary checkout), its store created when missing.

<a id="interface-requireBrainstorm"></a>

**`requireBrainstorm`** · `src/plan/brainstorm.ts:228-232` · function · ×2 files · ×2 uses

```ts
export function requireBrainstorm(repo: string): Brainstorm
```

The brainstorm of `repo`; `not_found` when it has no brainstorm store.

<a id="interface-BrainstormRoleName"></a>

**`BrainstormRoleName`** · `src/plan/brainstorm.ts:108` · type · ×1 files · ×1 uses

```ts
export type BrainstormRoleName
```

<a id="interface-PointKind"></a>

**`PointKind`** · `src/plan/brainstorm.ts:82` · type · ×1 files · ×1 uses

```ts
export type PointKind
```

<a id="interface-brainstormSession"></a>

**`brainstormSession`** · `src/plan/brainstorm.ts:253-261` · function · ×1 files · ×2 uses

```ts
export function brainstormSession(origin: string): BrainstormMark | null
```

The brainstorm `origin` opened, null for an ordinary session.

<a id="interface-fromParam"></a>

**`fromParam`** · `src/plan/brainstorm.ts:303-315` · function · ×1 files · ×1 uses

```ts
export async function fromParam(repo: string, value: string[] | undefined, origin: string | null): Promise<string[] | undefined>
```

The checked `from` ids: each a live idea or decision of the brainstorm the caller's session has open (else the task repo's); undefined when absent or empty.

<a id="interface-latestBrainstormSession"></a>

**`latestBrainstormSession`** · `src/plan/brainstorm.ts:264-272` · function · ×1 files · ×1 uses

```ts
export function latestBrainstormSession(repo: string): string | null
```

The session that last opened the brainstorm of `repo` (the newest mark), null when none did.

<a id="interface-sessionBrainstormLook"></a>

**`sessionBrainstormLook`** · `src/plan/brainstorm.ts:295-300` · function · ×1 files · ×1 uses

```ts
export async function sessionBrainstormLook(origin: string): Promise<BrainstormLook | null>
```

The brainstorm of the session's mark; null for an ordinary session or a brainstorm without store (never creates one).

<a id="interface-BrainstormMark"></a>

**`BrainstormMark`** · `src/plan/brainstorm.ts:235` · type · ×0 files · ×0 uses

```ts
export type BrainstormMark
```

`seqs`: each log's last seq when the session opened the brainstorm; absent in marks written before it was stored.

<a id="interface-POINT_KINDS"></a>

**`POINT_KINDS`** · `src/plan/brainstorm.ts:81` · constant · ×0 files · ×0 uses

```ts
export const POINT_KINDS
```

<a id="interface-brainstormStore"></a>

**`brainstormStore`** · `src/plan/brainstorm.ts:179-181` · function · ×0 files · ×0 uses

```ts
export function brainstormStore(repo: string): string
```

<a id="interface-itemsByPriority"></a>

**`itemsByPriority`** · `src/plan/brainstorm.ts:275-281` · function · ×0 files · ×0 uses

```ts
export async function itemsByPriority<F extends Fields>(log: Log<F>): Promise<Item<F>[]>
```

The log's live items, highest priority first (stable, so equal priorities keep add order).
