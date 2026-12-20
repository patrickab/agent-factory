# `src/pi/brainstorm-session.ts`

Brainstorm tool and per-turn change diff, scoped to the session's own records, for a marked brainstorm session.

Once `brainstorm.open` has marked a session origin, registers the supervisor's `brainstorm` tool over a brainstorm bound to that origin, so its adds belong to the session (wrapped by `withApproval`: refuses edits of specifications whose wave takes no goal and runs `startApprovedPlan` after a plan/specification add or edit). Before each user turn builds a `brainstorm-diff` message from the changes of records whose `sessions` names this origin only: the user's as id, op and a one-line excerpt per changed field, the supervisor's writes as one line each, factory writes as counts per own plan. Seen seqs start from the mark's baseline and are overridden by diff messages on the session branch, so reloads keep them.

Consumes:
- plan/brainstorm.ts brainstormSession, markBrainstormSession, openBrainstorm, sessionsOf, role tool (its help names each field's format)
- memory-store role tool: list answers a compact index, list with id one full item, add/edit answer one line `<op> <id> seq <n>`; schema diff lines
- plan/plan-approval.ts startApprovedPlan, requireSpecificationEditable, approvalPlanName
- views/cards.ts fenced
- session branch entries (only earlier brainstorm-diff messages)

Provides:
- BRAINSTORM_DIFF
- registerBrainstormTools(pi, origin)
- brainstormDiffMessage(origin, branch)
- BranchEntry type

Invariants:
- The tool's `data` param description is replaced: it says lines fields (today, requirements, constraints, from) are arrays of single-line strings, never one string, and that with list it narrows the index (e.g. {plan_name})
- The tool's description and `id` param description say list gives an index, list with id one full record, list with data {plan_name} one plan's index
- A plan's start outcome is appended as a second text block after memory-store's one-line write answer
- Other sessions' records and records without `sessions` never appear in the diff; the tool's explicit reads still show every record
- A record's owner is the last `sessions` its log's actions wrote (add or adopting edit), so removes of own records still show
- Each diff's seq range spans every action of the log, so skipped records are not re-read
- Tool registration happens once per extension (WeakSet)
- Supervisor writes are recognised by `by: supervisor` in the log, not by tool results on the branch, so codemode-made writes also show as one line
- `by` cannot tell supervisor sessions apart: all write as `supervisor`
- A user's changed field is shown on one line, whitespace collapsed, cut at 300 chars
- A plan that fails to start leaves the item written; the outcome is appended to the tool text
- A first diff never sends history: a mark without baseline gets the current seqs written and no message that turn
- No message is injected when nothing changed

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)

## Imported by

- [`src/pi/cards-tui.ts`](cards-tui.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`BRAINSTORM_DIFF`](#interface-BRAINSTORM_DIFF) | constant | ×1 | ×1 |  | `src/pi/brainstorm-session.ts:26` |
| [`brainstormDiffMessage`](#interface-brainstormDiffMessage) | function | ×1 | ×1 | The marked brainstorm's turn diff for its supervisor. | `src/pi/brainstorm-session.ts:192-204` |
| [`registerBrainstormTools`](#interface-registerBrainstormTools) | function | ×1 | ×2 | Once `origin` is marked, open its brainstorm and register the supervisor's brainstorm tool, once per extension. | `src/pi/brainstorm-session.ts:50-57` |
| [`BranchEntry`](#interface-BranchEntry) | type | ×0 | ×0 |  | `src/pi/brainstorm-session.ts:29` |

<a id="interface-BRAINSTORM_DIFF"></a>

**`BRAINSTORM_DIFF`** · `src/pi/brainstorm-session.ts:26` · constant · ×1 files · ×1 uses

```ts
export const BRAINSTORM_DIFF
```

<a id="interface-brainstormDiffMessage"></a>

**`brainstormDiffMessage`** · `src/pi/brainstorm-session.ts:192-204` · function · ×1 files · ×1 uses

```ts
export async function brainstormDiffMessage(origin: string, branch: Iterable<BranchEntry>)
```

The marked brainstorm's turn diff for its supervisor.

<a id="interface-registerBrainstormTools"></a>

**`registerBrainstormTools`** · `src/pi/brainstorm-session.ts:50-57` · function · ×1 files · ×2 uses

```ts
export async function registerBrainstormTools(pi: ExtensionAPI, origin: string): Promise<void>
```

Once `origin` is marked, open its brainstorm and register the supervisor's brainstorm tool, once per extension.

<a id="interface-BranchEntry"></a>

**`BranchEntry`** · `src/pi/brainstorm-session.ts:29` · type · ×0 files · ×0 uses

```ts
export type BranchEntry
```
