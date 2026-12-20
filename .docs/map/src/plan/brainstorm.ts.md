# `src/plan/brainstorm.ts`

A repository's brainstorm: seven memory-store Logs, role schemas, record ownership by session, marks, `from` checks.

One store `<repo dir>/brainstorm` holds seven Logs (idea, question, decision, plan, specification, point, feedback) under `<memoryStoreRoot>/<store>/run/*.jsonl`, shared by every session of the repository. `LinkedLog` checks before any add/edit each sent field's value format (refusing with the field and a valid example call), then that each `from` id names a live record of this brainstorm, and keeps `sessions`: a session-bound brainstorm (`openBrainstorm`/`requireBrainstorm` with an origin) stamps its adds with that origin and adopts a record without `sessions` on edit; an add without session gets the union of its `from` records' sessions. Also defines the role schemas, session marks (`<factoryHome>/brainstorm-sessions/<origin>.json`, `{repo, store, seqs}`), `lookBrainstorm`, priority ordering and `fromParam` (a task's `from` must be live ideas or decisions).

Consumes:
- memory-store Log, record, schema, Role
- answers.ts BRAINSTORM_RECORDS, FEEDBACK_KINDS
- store.ts memoryStoreRoot
- settings.ts factoryHome

Provides:
- Brainstorm, BrainstormMark, BrainstormRoleName, PointKind, POINT_KINDS
- openBrainstorm and requireBrainstorm (optional origin: writes as that session's), findBrainstorm, brainstormStore, lookBrainstorm, sessionBrainstormLook
- brainstormOf(repo, origin): the cached Brainstorm without touching disk; the thread supervisor's tool table reads the brainstorm tool's schema from brainstormOf("", null)
- sessionsOf: a record's owning session origins, [] for records older than the field
- markBrainstormSession (writes the mark with each log's last seq as baseline; also serves brainstorm.open), brainstormSession, itemsByPriority, fromParam

Invariants:
- Every record is built through formattedRecord: each field's describe starts with its value format (e.g. `an array of single-line strings`), which memory-store's role tool prints as the help
- A write with a field of the wrong format is refused (`invalid`) before the from check, naming the field, its format and a JSON call with every bad value replaced by a valid one (a string for a lines field becomes its non-empty lines); unknown fields are left to memory-store
- `from` is the only link: every from id is checked live when written; a question is answered while a live decision's from names it (derived in brainstorm-graph.ts, never kept by hand)
- `sessions` is written on add, or once by a session's edit of a record without it; no role schema shows or accepts it, so tool lists, diffs and the user's calls never see or write it
- `factory_plans` on a plan record is not user-editable: only the approval writes it
- Role tables live here because they name this repository's Logs
- A specification's `estimate` is optional: items written before the field lack it, and memory-store's read path does not check fields, so older releases still read items carrying it
- A mark's `seqs` is optional: marks written before baselines existed lack it and readers treat that as legacy

State:
- module-level Map of Brainstorm objects by repo path and origin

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
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/brainstorm-session.ts`](../pi/brainstorm-session.ts.md)
- [`src/plan/feedback.ts`](feedback.ts.md)
- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/plan/plan-points.ts`](plan-points.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/plan/sync-facts.ts`](sync-facts.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`Brainstorm`](#interface-Brainstorm) | type | ×6 | ×16 |  | `src/plan/brainstorm.ts:236-251` |
| [`findBrainstorm`](#interface-findBrainstorm) | function | ×3 | ×3 | The brainstorm of `repo`, or null when it has no brainstorm store. | `src/plan/brainstorm.ts:310-312` |
| [`openBrainstorm`](#interface-openBrainstorm) | function | ×3 | ×5 | The brainstorm of `repo` (its primary checkout), its store created when missing; with `origin`, each add is stamped as… | `src/plan/brainstorm.ts:304-307` |
| [`brainstormSession`](#interface-brainstormSession) | function | ×2 | ×4 | The brainstorm `origin` opened, null for an ordinary session. | `src/plan/brainstorm.ts:339-347` |
| [`lookBrainstorm`](#interface-lookBrainstorm) | function | ×2 | ×2 | Every log of the brainstorm as the user sees it. | `src/plan/brainstorm.ts:363-367` |
| [`markBrainstormSession`](#interface-markBrainstormSession) | function | ×2 | ×2 | Make `origin` a factory session of the brainstorm of `repo`, with each log's last seq as its baseline; a later call… | `src/plan/brainstorm.ts:330-336` |
| [`requireBrainstorm`](#interface-requireBrainstorm) | function | ×2 | ×2 | The brainstorm of `repo`, its writes as `origin`'s like `openBrainstorm`'s; `not_found` when it has no brainstorm store. | `src/plan/brainstorm.ts:315-318` |
| [`sessionsOf`](#interface-sessionsOf) | function | ×2 | ×3 | The sessions a record's values name; none for a record older than the field. | `src/plan/brainstorm.ts:74-76` |
| [`BrainstormRoleName`](#interface-BrainstormRoleName) | type | ×1 | ×1 |  | `src/plan/brainstorm.ts:170` |
| [`PointKind`](#interface-PointKind) | type | ×1 | ×1 |  | `src/plan/brainstorm.ts:143` |
| [`brainstormOf`](#interface-brainstormOf) | function | ×1 | ×1 |  | `src/plan/brainstorm.ts:273-301` |
| [`fromParam`](#interface-fromParam) | function | ×1 | ×1 | The checked `from` ids: each a live idea or decision of the brainstorm the caller's session has open (else the task… | `src/plan/brainstorm.ts:378-390` |
| [`sessionBrainstormLook`](#interface-sessionBrainstormLook) | function | ×1 | ×1 | The brainstorm of the session's mark; null for an ordinary session or a brainstorm without store (never creates one). | `src/plan/brainstorm.ts:370-375` |
| [`BrainstormMark`](#interface-BrainstormMark) | type | ×0 | ×0 | `seqs`: each log's last seq when the session opened the brainstorm; absent in marks written before it was stored. | `src/plan/brainstorm.ts:321` |
| [`POINT_KINDS`](#interface-POINT_KINDS) | constant | ×0 | ×0 |  | `src/plan/brainstorm.ts:142` |
| [`brainstormStore`](#interface-brainstormStore) | function | ×0 | ×0 |  | `src/plan/brainstorm.ts:265-267` |
| [`itemsByPriority`](#interface-itemsByPriority) | function | ×0 | ×0 | The log's live items, highest priority first (stable, so equal priorities keep add order). | `src/plan/brainstorm.ts:350-356` |

<a id="interface-Brainstorm"></a>

**`Brainstorm`** · `src/plan/brainstorm.ts:236-251` · type · ×6 files · ×16 uses

```ts
export type Brainstorm
```

<a id="interface-findBrainstorm"></a>

**`findBrainstorm`** · `src/plan/brainstorm.ts:310-312` · function · ×3 files · ×3 uses

```ts
export function findBrainstorm(repo: string): Brainstorm | null
```

The brainstorm of `repo`, or null when it has no brainstorm store.

<a id="interface-openBrainstorm"></a>

**`openBrainstorm`** · `src/plan/brainstorm.ts:304-307` · function · ×3 files · ×5 uses

```ts
export async function openBrainstorm(repo: string, origin?: string): Promise<Brainstorm>
```

The brainstorm of `repo` (its primary checkout), its store created when missing; with `origin`, each add is stamped as that session's.

<a id="interface-brainstormSession"></a>

**`brainstormSession`** · `src/plan/brainstorm.ts:339-347` · function · ×2 files · ×4 uses

```ts
export function brainstormSession(origin: string): BrainstormMark | null
```

The brainstorm `origin` opened, null for an ordinary session.

<a id="interface-lookBrainstorm"></a>

**`lookBrainstorm`** · `src/plan/brainstorm.ts:363-367` · function · ×2 files · ×2 uses

```ts
export async function lookBrainstorm(brainstorm: Brainstorm): Promise<BrainstormLook>
```

Every log of the brainstorm as the user sees it.

<a id="interface-markBrainstormSession"></a>

**`markBrainstormSession`** · `src/plan/brainstorm.ts:330-336` · function · ×2 files · ×2 uses

```ts
export async function markBrainstormSession(origin: string, repo: string): Promise<BrainstormMark & { seqs: Record<BrainstormRecordName, number> }>
```

Make `origin` a factory session of the brainstorm of `repo`, with each log's last seq as its baseline; a later call overwrites: a session works with the brainstorm it opened last.

<a id="interface-requireBrainstorm"></a>

**`requireBrainstorm`** · `src/plan/brainstorm.ts:315-318` · function · ×2 files · ×2 uses

```ts
export function requireBrainstorm(repo: string, origin?: string): Brainstorm
```

The brainstorm of `repo`, its writes as `origin`'s like `openBrainstorm`'s; `not_found` when it has no brainstorm store.

<a id="interface-sessionsOf"></a>

**`sessionsOf`** · `src/plan/brainstorm.ts:74-76` · function · ×2 files · ×3 uses

```ts
export function sessionsOf(values: Record<string, unknown> | undefined): string[]
```

The sessions a record's values name; none for a record older than the field.

<a id="interface-BrainstormRoleName"></a>

**`BrainstormRoleName`** · `src/plan/brainstorm.ts:170` · type · ×1 files · ×1 uses

```ts
export type BrainstormRoleName
```

<a id="interface-PointKind"></a>

**`PointKind`** · `src/plan/brainstorm.ts:143` · type · ×1 files · ×1 uses

```ts
export type PointKind
```

<a id="interface-brainstormOf"></a>

**`brainstormOf`** · `src/plan/brainstorm.ts:273-301` · function · ×1 files · ×1 uses

```ts
export function brainstormOf(repo: string, origin: string | null): Brainstorm
```

<a id="interface-fromParam"></a>

**`fromParam`** · `src/plan/brainstorm.ts:378-390` · function · ×1 files · ×1 uses

```ts
export async function fromParam(repo: string, value: string[] | undefined, origin: string | null): Promise<string[] | undefined>
```

The checked `from` ids: each a live idea or decision of the brainstorm the caller's session has open (else the task repo's); undefined when absent or empty.

<a id="interface-sessionBrainstormLook"></a>

**`sessionBrainstormLook`** · `src/plan/brainstorm.ts:370-375` · function · ×1 files · ×1 uses

```ts
export async function sessionBrainstormLook(origin: string): Promise<BrainstormLook | null>
```

The brainstorm of the session's mark; null for an ordinary session or a brainstorm without store (never creates one).

<a id="interface-BrainstormMark"></a>

**`BrainstormMark`** · `src/plan/brainstorm.ts:321` · type · ×0 files · ×0 uses

```ts
export type BrainstormMark
```

`seqs`: each log's last seq when the session opened the brainstorm; absent in marks written before it was stored.

<a id="interface-POINT_KINDS"></a>

**`POINT_KINDS`** · `src/plan/brainstorm.ts:142` · constant · ×0 files · ×0 uses

```ts
export const POINT_KINDS
```

<a id="interface-brainstormStore"></a>

**`brainstormStore`** · `src/plan/brainstorm.ts:265-267` · function · ×0 files · ×0 uses

```ts
export function brainstormStore(repo: string): string
```

<a id="interface-itemsByPriority"></a>

**`itemsByPriority`** · `src/plan/brainstorm.ts:350-356` · function · ×0 files · ×0 uses

```ts
export async function itemsByPriority<F extends Fields>(log: Log<F>): Promise<Item<F>[]>
```

The log's live items, highest priority first (stable, so equal priorities keep add order).
