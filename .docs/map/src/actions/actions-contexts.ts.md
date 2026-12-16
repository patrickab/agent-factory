# `src/actions/actions-contexts.ts`

contexts.get: the recorded launch contexts and cache share of an agent by handle <type>:<id>.

Validates the handle's type against MODEL_ROLES+TASK_ROLES, finds the agent's sessions from its agent records (handleRecords, sessionRecords), reads each session's context record and answers launches ordered by `at`. Quiet card: one row per launch, text of the latest launch's parts.

Consumes:
- handleRecords, sessionRecords from src/agents/agent-runs.ts
- readAgentContexts from src/agents/agent-contexts.ts
- MODEL_ROLES, TASK_ROLES

Provides:
- Action contexts.get {agent} -> {agent, contexts[]}

Invariants:
- invalid for a handle without `<type>:` or an unknown type; contexts is [] when none recorded

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`CONTEXTS`](#interface-CONTEXTS) | constant | ×1 | ×1 |  | `src/actions/actions-contexts.ts:34-57` |

<a id="interface-CONTEXTS"></a>

**`CONTEXTS`** · `src/actions/actions-contexts.ts:34-57` · constant · ×1 files · ×1 uses

```ts
export const CONTEXTS
```
