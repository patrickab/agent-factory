# `src/base/draft.ts`

Drafts a factory.yaml from the shipped template, filling gates from factory/gates.sh when present.

`initDraft(root)` reads factory.template.yaml and, when the checkout has `factory/gates.sh`, replaces the empty `gates: []` and `merge_gates: []` lines by gates calling that script; otherwise returns the template unchanged with an empty source.

Consumes:
- factory.template.yaml next to it
- the checkout's factory/gates.sh (existence only)

Provides:
- initDraft(root): {text, source}
- fill, GATES_SCRIPT, TEMPLATE_PATH

Invariants:
- fill matches a whole line (`^key: \[\]$`) so `gates` never matches inside `merge_gates`

## Directory

- [`src/base/`](../base.md)

## Imported by

- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`initDraft`](#interface-initDraft) | function | ×2 | ×2 | `source` is the script the gates come from, empty when the template is left as it is. | `src/base/draft.ts:12-19` |
| [`GATES_SCRIPT`](#interface-GATES_SCRIPT) | constant | ×0 | ×0 |  | `src/base/draft.ts:5` |
| [`TEMPLATE_PATH`](#interface-TEMPLATE_PATH) | constant | ×0 | ×0 |  | `src/base/draft.ts:6` |
| [`fill`](#interface-fill) | constant | ×0 | ×0 | Fills the empty list of `key` (a whole line, so `gates` never matches inside `merge_gates`). | `src/base/draft.ts:9` |

<a id="interface-initDraft"></a>

**`initDraft`** · `src/base/draft.ts:12-19` · function · ×2 files · ×2 uses

```ts
export function initDraft(root: string): { text: string; source: string }
```

`source` is the script the gates come from, empty when the template is left as it is.

<a id="interface-GATES_SCRIPT"></a>

**`GATES_SCRIPT`** · `src/base/draft.ts:5` · constant · ×0 files · ×0 uses

```ts
export const GATES_SCRIPT
```

<a id="interface-TEMPLATE_PATH"></a>

**`TEMPLATE_PATH`** · `src/base/draft.ts:6` · constant · ×0 files · ×0 uses

```ts
export const TEMPLATE_PATH
```

<a id="interface-fill"></a>

**`fill`** · `src/base/draft.ts:9` · constant · ×0 files · ×0 uses

```ts
export const fill
```

Fills the empty list of `key` (a whole line, so `gates` never matches inside `merge_gates`).
