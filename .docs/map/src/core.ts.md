# `src/core.ts`

The one module clients import: re-exports ACTIONS, callAction, FactoryError and view types.

Pure re-export surface (package export "."): ACTIONS/callAction/ActionName/ActionResult/CallOptions from actions/namespaces.ts, FactoryError from base/util.ts, ActionSpec, task view types, OrchestratorView.

Consumes:
- src/actions/namespaces.ts
- src/base/util.ts
- src/actions/action.ts
- src/task/task-views.ts
- src/answers.ts

Provides:
- Core API: callAction(name, params, options) over plain JSON
- ACTIONS table

## Directory

- [`src/`](../src.md)

## Imports

- [`src/actions/action.ts`](actions/action.ts.md)
- [`src/actions/namespaces.ts`](actions/namespaces.ts.md)
- [`src/answers.ts`](answers.ts.md)
- [`src/base/util.ts`](base/util.ts.md)
- [`src/task/task-views.ts`](task/task-views.ts.md)

## Imported by

- [`scripts/waves-list-sample.ts`](../scripts/waves-list-sample.ts.md)
- [`src/cli.ts`](cli.ts.md)
- [`src/pi/notifier.ts`](pi/notifier.ts.md)
- [`src/pi/tool.ts`](pi/tool.ts.md)
- [`src/scenarios/scenario-kit.ts`](scenarios/scenario-kit.ts.md)
- [`src/task/core-test-kit.ts`](task/core-test-kit.ts.md)
- [`src/wave/wave-test-kit.ts`](wave/wave-test-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`callAction`](actions/namespaces.ts.md#interface-callAction) | re-export | ×4 | ×8 | from src/actions/namespaces.ts | `src/core.ts:6` |
| [`ActionResult`](actions/namespaces.ts.md#interface-ActionResult) | re-export | ×2 | ×3 | from src/actions/namespaces.ts | `src/core.ts:6` |
| [`FactoryError`](base/util.ts.md#interface-FactoryError) | re-export | ×2 | ×8 | from src/base/util.ts | `src/core.ts:7` |
| [`ACTIONS`](actions/namespaces.ts.md#interface-ACTIONS) | re-export | ×1 | ×6 | from src/actions/namespaces.ts | `src/core.ts:6` |
| [`ActionName`](actions/namespaces.ts.md#interface-ActionName) | re-export | ×1 | ×1 | from src/actions/namespaces.ts | `src/core.ts:6` |
| [`TaskView`](task/task-views.ts.md#interface-TaskView) | re-export | ×1 | ×2 | from src/task/task-views.ts | `src/core.ts:9` |
| [`ActionSpec`](actions/action.ts.md#interface-ActionSpec) | re-export | ×0 | ×0 | from src/actions/action.ts | `src/core.ts:8` |
| [`CallOptions`](actions/namespaces.ts.md#interface-CallOptions) | re-export | ×0 | ×0 | from src/actions/namespaces.ts | `src/core.ts:6` |
| [`FactoryErrorCode`](base/util.ts.md#interface-FactoryErrorCode) | re-export | ×0 | ×0 | from src/base/util.ts | `src/core.ts:7` |
| [`FactoryErrorDetail`](base/util.ts.md#interface-FactoryErrorDetail) | re-export | ×0 | ×0 | from src/base/util.ts | `src/core.ts:7` |
| [`OrchestratorView`](answers.ts.md#interface-OrchestratorView) | re-export | ×0 | ×0 | from src/answers.ts | `src/core.ts:10` |
| [`TaskActionName`](task/task-views.ts.md#interface-TaskActionName) | re-export | ×0 | ×0 | from src/task/task-views.ts | `src/core.ts:9` |
| [`TimelineEntry`](task/task-views.ts.md#interface-TimelineEntry) | re-export | ×0 | ×0 | from src/task/task-views.ts | `src/core.ts:9` |
| [`TimelineKind`](task/task-views.ts.md#interface-TimelineKind) | re-export | ×0 | ×0 | from src/task/task-views.ts | `src/core.ts:9` |

<a id="interface-callAction"></a>

**`callAction`** · `src/core.ts:6` · re-export · ×4 files · ×8 uses

Defined in [`src/actions/namespaces.ts`](actions/namespaces.ts.md#interface-callAction)

<a id="interface-ActionResult"></a>

**`ActionResult`** · `src/core.ts:6` · re-export · ×2 files · ×3 uses

Defined in [`src/actions/namespaces.ts`](actions/namespaces.ts.md#interface-ActionResult)

<a id="interface-FactoryError"></a>

**`FactoryError`** · `src/core.ts:7` · re-export · ×2 files · ×8 uses

Defined in [`src/base/util.ts`](base/util.ts.md#interface-FactoryError)

<a id="interface-ACTIONS"></a>

**`ACTIONS`** · `src/core.ts:6` · re-export · ×1 files · ×6 uses

Defined in [`src/actions/namespaces.ts`](actions/namespaces.ts.md#interface-ACTIONS)

<a id="interface-ActionName"></a>

**`ActionName`** · `src/core.ts:6` · re-export · ×1 files · ×1 uses

Defined in [`src/actions/namespaces.ts`](actions/namespaces.ts.md#interface-ActionName)

<a id="interface-TaskView"></a>

**`TaskView`** · `src/core.ts:9` · re-export · ×1 files · ×2 uses

Defined in [`src/task/task-views.ts`](task/task-views.ts.md#interface-TaskView)

<a id="interface-ActionSpec"></a>

**`ActionSpec`** · `src/core.ts:8` · re-export · ×0 files · ×0 uses

Defined in [`src/actions/action.ts`](actions/action.ts.md#interface-ActionSpec)

<a id="interface-CallOptions"></a>

**`CallOptions`** · `src/core.ts:6` · re-export · ×0 files · ×0 uses

Defined in [`src/actions/namespaces.ts`](actions/namespaces.ts.md#interface-CallOptions)

<a id="interface-FactoryErrorCode"></a>

**`FactoryErrorCode`** · `src/core.ts:7` · re-export · ×0 files · ×0 uses

Defined in [`src/base/util.ts`](base/util.ts.md#interface-FactoryErrorCode)

<a id="interface-FactoryErrorDetail"></a>

**`FactoryErrorDetail`** · `src/core.ts:7` · re-export · ×0 files · ×0 uses

Defined in [`src/base/util.ts`](base/util.ts.md#interface-FactoryErrorDetail)

<a id="interface-OrchestratorView"></a>

**`OrchestratorView`** · `src/core.ts:10` · re-export · ×0 files · ×0 uses

Defined in [`src/answers.ts`](answers.ts.md#interface-OrchestratorView)

<a id="interface-TaskActionName"></a>

**`TaskActionName`** · `src/core.ts:9` · re-export · ×0 files · ×0 uses

Defined in [`src/task/task-views.ts`](task/task-views.ts.md#interface-TaskActionName)

<a id="interface-TimelineEntry"></a>

**`TimelineEntry`** · `src/core.ts:9` · re-export · ×0 files · ×0 uses

Defined in [`src/task/task-views.ts`](task/task-views.ts.md#interface-TimelineEntry)

<a id="interface-TimelineKind"></a>

**`TimelineKind`** · `src/core.ts:9` · re-export · ×0 files · ×0 uses

Defined in [`src/task/task-views.ts`](task/task-views.ts.md#interface-TimelineKind)
