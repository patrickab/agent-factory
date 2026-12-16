# `src/pi/scout-map-write.ts`

The scout's factory tools: map_read/map_write, read-only git, and the read-only bash guard.

Extension loaded for the scout role by factory-agent.ts. Registers the read-only bash guard, the git tool and map_read/map_write whose context comes from the scout's agent values (map store, commit, scout dir) and its record's declaration (plan, `writes`) via `readScout`. Throws when run outside a scout.

Consumes:
- agents/scouts.ts SCOUT_*_ENV, readScout
- git-tool.ts, map-tools.ts, read-only-bash.ts
- agent-values.ts agentValue

Provides:
- default extension function for the scout role

Invariants:
- Map store, commit and scout directory come from agent values at each call, never from the model

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/git-tool.ts`](git-tool.ts.md)
- [`src/pi/map-tools.ts`](map-tools.ts.md)
- [`src/pi/read-only-bash.ts`](read-only-bash.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`default`](#interface-default) | function | ×0 | ×0 |  | `src/pi/scout-map-write.ts:16-29` |

<a id="interface-default"></a>

**`default`** · `src/pi/scout-map-write.ts:16-29` · function · ×0 files · ×0 uses

```ts
export default function (pi: ExtensionAPI)
```
