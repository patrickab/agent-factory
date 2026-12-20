# `src/pi/brainstorm-session.ts`

Brainstorm tool and change digests, scoped to the session's own records, for Pi and thread supervisor sessions.

Once `brainstorm.open` has marked a session origin, registers the supervisor's `brainstorm` tool over a brainstorm bound to that origin, so its adds belong to the session (wrapped by `withApproval`: refuses edits of specifications whose wave takes no goal and runs `startApprovedPlan` after a plan/specification add or edit). The same tool serves a thread bound as supervisor through the supervisor's agent tool table. Before each Pi user turn it builds a `brainstorm-diff` message from the changes of records whose `sessions` names this origin; a bound supervisor thread instead gets the same digest, minus its own writes, at the head of its next tool answer, its told seqs kept in its supervisor binding.

Consumes:
- plan/brainstorm.ts brainstormSession, markBrainstormSession, openBrainstorm, sessionsOf, role tool (its help names each field's format)
- memory-store role tool: list answers a compact index, list with id one full item, add/edit answer one line `<op> <id> seq <n>`; schema diff lines
- plan/plan-approval.ts startApprovedPlan, requireSpecificationEditable, approvalPlanName
- agents/tool-server.ts readSupervisorBinding, supervisorBindingPath (the thread's `seen`)
- views/cards.ts fenced
- session branch entries (only earlier brainstorm-diff messages)

Provides:
- BRAINSTORM_DIFF, BRAINSTORM_TOOL (the tool's name)
- registerBrainstormTools(pi, origin)
- supervisorBrainstormTool(brainstorm, origin): the supervisor's tool with its plan approval, reused by pi/agent-tools.ts
- supervisorDiffs(brainstorm, origin, seen, showsOwnWrites): the digest text and seq ranges per log
- brainstormDiffMessage(origin, branch): the Pi turn's diff message (own writes shown)
- threadSupervisorDigest(session): a bound thread's digest text (own writes hidden) and `tell()` that writes the seqs read as the binding's `seen`; null when unbound, unmarked or nothing changed
- BranchEntry, BrainstormTool types

Invariants:
- The tool's `data` param description is replaced: it says lines fields (today, requirements, constraints, from) are arrays of single-line strings, never one string, and that with list it narrows the index (e.g. {plan_name})
- The tool's description and `id` param description say list gives an index, list with id one full record, list with data {plan_name} one plan's index
- A plan's start outcome is appended as a second text block after memory-store's one-line write answer
- Other sessions' records and records without `sessions` never appear in a digest; the tool's explicit reads still show every record
- A record's owner is the last `sessions` its log's actions wrote (add or adopting edit), so removes of own records still show
- Each diff's seq range spans every action of the log, so skipped records are not re-read
- Tool registration happens once per extension (WeakSet)
- Supervisor writes are recognised by `by: supervisor` in the log, not by tool results on the branch, so codemode-made writes also show as one line on Pi
- `by` cannot tell supervisor sessions apart: all write as `supervisor`, so a thread digest hides every supervisor session's write to its records
- A user's changed field is shown on one line, whitespace collapsed, cut at 300 chars
- A plan that fails to start leaves the item written; the outcome is appended to the tool text
- A first Pi diff never sends history: a mark without baseline gets the current seqs written and no message that turn
- No message or digest when nothing changed
- A thread digest starts from the binding's `seen`, else the mark's baseline; `tell` re-reads the binding and writes nothing when it was revoked meanwhile

State:
- Pi: seqs seen live in the session branch (details.logs of the last brainstorm-diff message)
- Thread supervisor: seqs told live in `seen` of `<factoryHome>/supervisors/<session>.json`

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/tool-server.ts`](../agents/tool-server.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/cards-tui.ts`](cards-tui.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`BRAINSTORM_DIFF`](#interface-BRAINSTORM_DIFF) | constant | ×1 | ×1 |  | `src/pi/brainstorm-session.ts:31` |
| [`BRAINSTORM_TOOL`](#interface-BRAINSTORM_TOOL) | constant | ×1 | ×2 |  | `src/pi/brainstorm-session.ts:32` |
| [`brainstormDiffMessage`](#interface-brainstormDiffMessage) | function | ×1 | ×1 | The marked brainstorm's turn diff for its supervisor. | `src/pi/brainstorm-session.ts:206-218` |
| [`registerBrainstormTools`](#interface-registerBrainstormTools) | function | ×1 | ×2 | Once `origin` is marked, open its brainstorm and register the supervisor's brainstorm tool, once per extension. | `src/pi/brainstorm-session.ts:57-64` |
| [`supervisorBrainstormTool`](#interface-supervisorBrainstormTool) | function | ×1 | ×2 | The supervisor's brainstorm tool of `brainstorm` for session `origin`, with its plan approval. | `src/pi/brainstorm-session.ts:67-69` |
| [`threadSupervisorDigest`](#interface-threadSupervisorDigest) | function | ×1 | ×1 | What changed in the brainstorm records of the bound supervisor thread `session` since it was last told; null when… | `src/pi/brainstorm-session.ts:224-247` |
| [`BrainstormTool`](#interface-BrainstormTool) | type | ×0 | ×0 |  | `src/pi/brainstorm-session.ts:71` |
| [`BranchEntry`](#interface-BranchEntry) | type | ×0 | ×0 |  | `src/pi/brainstorm-session.ts:34` |
| [`supervisorDiffs`](#interface-supervisorDiffs) | function | ×0 | ×0 | The supervisor's view of each brainstorm log's changes since the seqs `seen` to the records of session `origin`, with… | `src/pi/brainstorm-session.ts:157-203` |

<a id="interface-BRAINSTORM_DIFF"></a>

**`BRAINSTORM_DIFF`** · `src/pi/brainstorm-session.ts:31` · constant · ×1 files · ×1 uses

```ts
export const BRAINSTORM_DIFF
```

<a id="interface-BRAINSTORM_TOOL"></a>

**`BRAINSTORM_TOOL`** · `src/pi/brainstorm-session.ts:32` · constant · ×1 files · ×2 uses

```ts
export const BRAINSTORM_TOOL
```

<a id="interface-brainstormDiffMessage"></a>

**`brainstormDiffMessage`** · `src/pi/brainstorm-session.ts:206-218` · function · ×1 files · ×1 uses

```ts
export async function brainstormDiffMessage(origin: string, branch: Iterable<BranchEntry>)
```

The marked brainstorm's turn diff for its supervisor.

<a id="interface-registerBrainstormTools"></a>

**`registerBrainstormTools`** · `src/pi/brainstorm-session.ts:57-64` · function · ×1 files · ×2 uses

```ts
export async function registerBrainstormTools(pi: ExtensionAPI, origin: string): Promise<void>
```

Once `origin` is marked, open its brainstorm and register the supervisor's brainstorm tool, once per extension.

<a id="interface-supervisorBrainstormTool"></a>

**`supervisorBrainstormTool`** · `src/pi/brainstorm-session.ts:67-69` · function · ×1 files · ×2 uses

```ts
export function supervisorBrainstormTool(brainstorm: Brainstorm, origin: string): BrainstormTool
```

The supervisor's brainstorm tool of `brainstorm` for session `origin`, with its plan approval.

<a id="interface-threadSupervisorDigest"></a>

**`threadSupervisorDigest`** · `src/pi/brainstorm-session.ts:224-247` · function · ×1 files · ×1 uses

```ts
export async function threadSupervisorDigest(session: string): Promise<{ text: string; tell(): Promise<void> } | null>
```

What changed in the brainstorm records of the bound supervisor thread `session` since it was last told; null when
nothing did, or the session is unbound or opened no brainstorm. `tell` records the seqs read as the binding's `seen`.

<a id="interface-BrainstormTool"></a>

**`BrainstormTool`** · `src/pi/brainstorm-session.ts:71` · type · ×0 files · ×0 uses

```ts
export type BrainstormTool
```

<a id="interface-BranchEntry"></a>

**`BranchEntry`** · `src/pi/brainstorm-session.ts:34` · type · ×0 files · ×0 uses

```ts
export type BranchEntry
```

<a id="interface-supervisorDiffs"></a>

**`supervisorDiffs`** · `src/pi/brainstorm-session.ts:157-203` · function · ×0 files · ×0 uses

```ts
export async function supervisorDiffs(
  brainstorm: Brainstorm,
  origin: string,
  seen: Record<string, number>,
  showsOwnWrites: boolean,
): Promise<{ text: string; logs: Record<string, LogRange> }>
```

The supervisor's view of each brainstorm log's changes since the seqs `seen` to the records of session `origin`, with
the seq range read per log; the range spans every action, so other records' changes are passed over for good.
`showsOwnWrites`: the supervisor's writes as one line each, else not at all.
