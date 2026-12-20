# `src/stats/cold-resumes.ts`

Detects requests sent after the prompt cache expired and records them per plan in run/cold-resumes.jsonl.

`coldResumes` is the pure rule over one session's entries in Pi's shapes: a request whose idle gap since the previous same-model call exceeds the cache lifetime (5 min short / 60 min long by CACHE_RETENTION), with cached tokens before and fewer read now, with its extra cost and a cause (tool_wait, next_review, the coder's state reason, orchestrator turn kind). `recordColdResumes` scans every session of a plan's callers (plan, its waves, their started tasks) through agent records, reads each through agentSessionEntries (Pi file or thread transcript) and appends new items to the plan store's log.

Consumes:
- Agent records (agents/agent-runs.ts), agentSessionEntries (agents/thread-transcript.ts)
- modelCall/callUsage (agents/metrics.ts)
- orchestratorTurnAt and wave events (wave/wave-record.ts)
- memory-store Log; memoryStoreRoot (base/store.ts)

Provides:
- coldResumes, recordColdResumes, readColdResumes, ColdResume, ColdResumeItem

Invariants:
- Item key is `<sessionId>/<entry>` (session id from the agent record): a resume is added once however often the scan runs
- Only message entries (not `usage` entries) can resume cold; compaction resets the previous-call search
- The first entry of a session is never a resume

State:
- `<memoryStoreRoot()>/<store>/run/cold-resumes.jsonl`

## Directory

- [`src/stats/`](../stats.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/agents/thread-transcript.ts`](../agents/thread-transcript.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)

## Imported by

- [`src/stats/plan-report.ts`](plan-report.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ColdResumeItem`](#interface-ColdResumeItem) | type | ×1 | ×1 |  | `src/stats/cold-resumes.ts:128` |
| [`readColdResumes`](#interface-readColdResumes) | function | ×1 | ×2 | The plan's cold resumes in the order added; none without a log. | `src/stats/cold-resumes.ts:176-178` |
| [`recordColdResumes`](#interface-recordColdResumes) | function | ×1 | ×1 | Appends the cold resumes of every session of the plan `store` that its log does not hold yet. | `src/stats/cold-resumes.ts:154-173` |
| [`ColdResume`](#interface-ColdResume) | interface | ×0 | ×0 |  | `src/stats/cold-resumes.ts:25-35` |
| [`coldResumes`](#interface-coldResumes) | function | ×0 | ×0 | The cold resumes among the requests of one session file's entries, in file order; `waveEvents`: the log of the… | `src/stats/cold-resumes.ts:73-105` |

<a id="interface-ColdResumeItem"></a>

**`ColdResumeItem`** · `src/stats/cold-resumes.ts:128` · type · ×1 files · ×1 uses

```ts
export type ColdResumeItem
```

<a id="interface-readColdResumes"></a>

**`readColdResumes`** · `src/stats/cold-resumes.ts:176-178` · function · ×1 files · ×2 uses

```ts
export async function readColdResumes(store: string): Promise<ColdResumeItem[]>
```

The plan's cold resumes in the order added; none without a log.

<a id="interface-recordColdResumes"></a>

**`recordColdResumes`** · `src/stats/cold-resumes.ts:154-173` · function · ×1 files · ×1 uses

```ts
export async function recordColdResumes(store: string, waves: readonly WaveFile[]): Promise<void>
```

Appends the cold resumes of every session of the plan `store` that its log does not hold yet.

<a id="interface-ColdResume"></a>

**`ColdResume`** · `src/stats/cold-resumes.ts:25-35` · interface · ×0 files · ×0 uses

```ts
export interface ColdResume
```

<a id="interface-coldResumes"></a>

**`coldResumes`** · `src/stats/cold-resumes.ts:73-105` · function · ×0 files · ×0 uses

```ts
export function coldResumes(entries: readonly Entry[], role: AgentRole, waveEvents: readonly WaveEvent[]): ColdResume[]
```

The cold resumes among the requests of one session file's entries, in file order; `waveEvents`: the log of the session's wave (none outside one).
