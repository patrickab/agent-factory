# `src/pi/scout-map-write.ts`

The scout's factory tools in Pi: map_read, map_write and git from the agent tool table, plus the read-only bash guard.

Extension loaded for the scout role by factory-agent.ts. Registers `git`, `map_read` and `map_write` from the agent tool table (`agent-tools.ts`), the same definitions a scout thread gets from the tool server, and keeps Pi's own bash behind the read-only guard.

Consumes:
- agent-tools.ts registerAgentTools
- read-only-bash.ts guardReadOnlyBash

Provides:
- default extension function for the scout role

Invariants:
- Map store, commit and scout directory come from agent values at each call (inside the table's tools), never from the model

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/read-only-bash.ts`](read-only-bash.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`default`](#interface-default) | function | ×0 | ×0 |  | `src/pi/scout-map-write.ts:12-15` |

<a id="interface-default"></a>

**`default`** · `src/pi/scout-map-write.ts:12-15` · function · ×0 files · ×0 uses

```ts
export default function (pi: ExtensionAPI)
```
