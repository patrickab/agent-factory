# `src/wave/scout-caller.ts`

Resolves who started a scout (wave, plan, task or session) from the pi-slot folder it runs in.

`scoutCallerOf(dir, origin)` finds the pi-slot whose directory contains `dir`, takes its owner, and returns the agent caller, the plan store and the wave overrides whose models the scout runs on. Lives in wave/ because it reads task and wave records, which lie above agents.

Consumes:
- pool/pi-slots lookPiSlots
- task/tasks readTask
- wave-store readWave
- agents/scouts realPath

Provides:
- scoutCallerOf

Invariants:
- A removed wave (not_found) yields no plan and no overrides rather than an error
- No owning slot or no task record: caller is the session (origin ?? null)

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Imported by

- [`src/actions/actions-scouts.ts`](../actions/actions-scouts.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`scoutCallerOf`](#interface-scoutCallerOf) | function | ×1 | ×1 | The caller of a scout started in `dir` (a real path), the store of its plan and the overrides of the wave whose models… | `src/wave/scout-caller.ts:30-41` |

<a id="interface-scoutCallerOf"></a>

**`scoutCallerOf`** · `src/wave/scout-caller.ts:30-41` · function · ×1 files · ×1 uses

```ts
export async function scoutCallerOf(dir: string, origin: string | undefined): Promise<{ caller: AgentCaller; plan: string | null; waveOverrides: WaveOverrides | null }>
```

The caller of a scout started in `dir` (a real path), the store of its plan and the overrides of the wave whose models it runs on.
