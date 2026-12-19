# `src/actions/actions-scouts.ts`

scouts.start and scouts.get over the scout domain, plus the supervisor's notice of an ended scout.

`start` refuses when run inside a scout (SCOUT_ID_ENV set), validates the concern, resolves dir (repo or cwd), finds caller/plan/wave overrides via scoutCallerOf, checks tier (supervisor only: mini|small) and calls sendScout; with `wait` blocks via waitForScout (15 min max). `get` answers one scout's view. The notice (key from scoutNoticeKey) goes only to session callers and carries only the report head (up to the first later section: RESULT, ANSWERS); that head reaches the model whole in the notice's brief, being the answer the scout was started for.

Consumes:
- sendScout, scoutView, scoutDirOf, waitForScout, scoutTier, SCOUT_LENGTHS, SUPERVISOR_SCOUT_TIERS, SCOUT_ID_ENV from src/agents/scouts.ts
- SCOUT_REPORT_SECTIONS, SCOUT_REPORT_HEAD_COUNT, SCOUT_MEMORY_SECTION from src/agents/prompts.ts
- scoutCallerOf from src/wave/scout-caller.ts
- scoutCard, scoutEndTitle, notice from src/views/cards.ts

Provides:
- Actions scouts.start, scouts.get
- Notice builder for ScoutView items

Invariants:
- A scout starts no scout
- A concern a scout of the same map is already on is joined, not restarted

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/agents/prompts.ts`](../agents/prompts.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/scout-caller.ts`](../wave/scout-caller.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SCOUTS`](#interface-SCOUTS) | constant | ×1 | ×1 |  | `src/actions/actions-scouts.ts:51-105` |

<a id="interface-SCOUTS"></a>

**`SCOUTS`** · `src/actions/actions-scouts.ts:51-105` · constant · ×1 files · ×1 uses

```ts
export const SCOUTS
```
