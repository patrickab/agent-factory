# `src/actions/actions-help.ts`

help: one action's full text, or every action one line each.

Built by helpNamespace(actionTable) so it needs no import of namespaces.ts: the table comes as a function read at each run. Answers {text} from agentActions; unknown name is not_found.

Consumes:
- agentActions from src/actions/action.ts
- action table getter from src/actions/namespaces.ts

Provides:
- helpNamespace factory, action `help {about?}`

Invariants:
- Lists every action, offered to the caller or not

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`helpNamespace`](#interface-helpNamespace) | function | ×1 | ×1 | The namespace; `actionTable` answers every action by name. | `src/actions/actions-help.ts:11-40` |

<a id="interface-helpNamespace"></a>

**`helpNamespace`** · `src/actions/actions-help.ts:11-40` · function · ×1 files · ×1 uses

```ts
export function helpNamespace(actionTable: () => Readonly<Record<string, ActionSpec>>)
```

The namespace; `actionTable` answers every action by name.
