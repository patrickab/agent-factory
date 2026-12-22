# `src/pi/map-tools.ts`

`map_read` and `map_write` tools over memory-store's repo map, with context from the caller, never the model.

`map_read` returns the module map, a directory page (logged as a read in the plan's map-use log) or a file's note with hash. `map_write` has four exclusive modes (overview, note, batch `notes` up to 150 written one by one, confirm), each checked against the working tree of `cwd` at a commit. Store, commit, author, plan, session and optional `writes`/`scoutDir` come from a context function asked at every call. A scout's `writes` restricts which directory overviews it may write (notes are free); its accepted writes go to its written log. `MAP_TOOL_SPECS` holds the same tools Pi-free for the agent tool table.

Consumes:
- memory-store/repo-map (readMapViews, readRepositoryIndex, writeNote, writeOverview, confirmNotes, guidance text)
- agents/map-use.ts recordMapUse
- agents/scouts.ts writtenLog, directoryPath
- tool.ts toolText, toolError

Provides:
- MAP_TOOLS, MapAgent, MapToolContext, MapTool
- MAP_TOOL_SPECS: map_read and map_write as label, description, snippet, schema and run(params, context)
- mapToolContext(cwd, commit, agent)
- registerMapTools(pi, names, context)
- registerSupervisorMapRead(pi)

Invariants:
- A call names exactly one write mode's fields, else refused with nothing written
- A batch refuses as a whole when empty, over 150 or with a repeated file; a refused entry blocks no other
- A supervisor session gets `map_read` only, at HEAD of its cwd, nothing logged

Facts:
- Importing this module loads Pi's runtime through tool.ts (cards-tui), about 350 ms: keep it out of often-run entries such as cli.ts

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/index.ts`](index.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`mapToolContext`](#interface-mapToolContext) | function | ×2 | ×4 | The map context of the repository `cwd` is a checkout of, at `commit`. | `src/pi/map-tools.ts:64-66` |
| [`registerSupervisorMapRead`](#interface-registerSupervisorMapRead) | function | ×2 | ×2 | A supervisor session's read-only `map_read`: the repository its cwd is a checkout of, at HEAD; no plan, so nothing is… | `src/pi/map-tools.ts:364-366` |
| [`MAP_TOOL_SPECS`](#interface-MAP_TOOL_SPECS) | constant | ×1 | ×2 | The map tools on a full context, Pi-free: the agent tool table (`agent-tools.ts`) serves them too. | `src/pi/map-tools.ts:328-349` |
| [`MapTool`](#interface-MapTool) | type | ×1 | ×1 |  | `src/pi/map-tools.ts:77` |
| [`MapToolContext`](#interface-MapToolContext) | type | ×1 | ×6 | `writes`: the only directories `map_write` may write (a scout's); `scoutDir`: where its writes are recorded. | `src/pi/map-tools.ts:57` |
| [`registerMapTools`](#interface-registerMapTools) | function | ×1 | ×1 | Registers the map tools `names`; `context` is asked at every call. | `src/pi/map-tools.ts:357-359` |
| [`MAP_TOOLS`](#interface-MAP_TOOLS) | constant | ×0 | ×0 |  | `src/pi/map-tools.ts:47` |
| [`MapAgent`](#interface-MapAgent) | type | ×0 | ×0 | Who calls the map tools: its role, the author its writes name, its plan (null: none) and pi session. | `src/pi/map-tools.ts:51` |
| [`MapToolName`](#interface-MapToolName) | type | ×0 | ×0 |  | `src/pi/map-tools.ts:48` |

<a id="interface-mapToolContext"></a>

**`mapToolContext`** · `src/pi/map-tools.ts:64-66` · function · ×2 files · ×4 uses

```ts
export async function mapToolContext(cwd: string, commit: string, agent: MapAgent): Promise<MapToolContext>
```

The map context of the repository `cwd` is a checkout of, at `commit`.

<a id="interface-registerSupervisorMapRead"></a>

**`registerSupervisorMapRead`** · `src/pi/map-tools.ts:364-366` · function · ×2 files · ×2 uses

```ts
export function registerSupervisorMapRead(pi: ExtensionAPI, exposure: ToolExposure = "direct"): void
```

A supervisor session's read-only `map_read`: the repository its cwd is a checkout of, at HEAD; no plan, so nothing is logged.

<a id="interface-MAP_TOOL_SPECS"></a>

**`MAP_TOOL_SPECS`** · `src/pi/map-tools.ts:328-349` · constant · ×1 files · ×2 uses

```ts
export const MAP_TOOL_SPECS
```

The map tools on a full context, Pi-free: the agent tool table (`agent-tools.ts`) serves them too.

<a id="interface-MapTool"></a>

**`MapTool`** · `src/pi/map-tools.ts:77` · type · ×1 files · ×1 uses

```ts
export type MapTool<Params, Context>
```

<a id="interface-MapToolContext"></a>

**`MapToolContext`** · `src/pi/map-tools.ts:57` · type · ×1 files · ×6 uses

```ts
export type MapToolContext
```

`writes`: the only directories `map_write` may write (a scout's); `scoutDir`: where its writes are recorded.

<a id="interface-registerMapTools"></a>

**`registerMapTools`** · `src/pi/map-tools.ts:357-359` · function · ×1 files · ×1 uses

```ts
export function registerMapTools(pi: ExtensionAPI, names: readonly MapToolName[], context: MapContextOf): void
```

Registers the map tools `names`; `context` is asked at every call.

<a id="interface-MAP_TOOLS"></a>

**`MAP_TOOLS`** · `src/pi/map-tools.ts:47` · constant · ×0 files · ×0 uses

```ts
export const MAP_TOOLS
```

<a id="interface-MapAgent"></a>

**`MapAgent`** · `src/pi/map-tools.ts:51` · type · ×0 files · ×0 uses

```ts
export type MapAgent
```

Who calls the map tools: its role, the author its writes name, its plan (null: none) and pi session.

<a id="interface-MapToolName"></a>

**`MapToolName`** · `src/pi/map-tools.ts:48` · type · ×0 files · ×0 uses

```ts
export type MapToolName
```
