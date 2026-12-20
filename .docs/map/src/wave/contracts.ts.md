# `src/wave/contracts.ts`

Wave contracts: memory-store facts tasks work by, their stamps, change diffs, apply and change reporting to waves.

Reads contracts (`<store>/run/contract/<name>/<fact>` or `<name>.md`) from the plan's memory-store, stamps them per task, diffs changes by lines, applies one op under the contracts lock (`applyContract`) and reports each change to open waves that list the contract (`reportContractChange`). Also builds the contracts prefix of a coder's first message and the coder-side `contractCheck`. Imports only light modules because the task runner loads it.

Consumes:
- src/base/store.ts memory-store ops (apply, facts, ls, memoryStoreRoot)
- task records (readTask, writeTask, tasksById, listTasks) and messageTask delivery from task/
- wave-store (listWaves, appendWaveEvent(s), pokeWave)
- lastFactoryState from task/session-inbox

Provides:
- applyContract (contracts.apply), writeWaveContract / writePlanContract (orchestrator and architect contract_write)
- readContract, contractsForLaunch, contractsByStability, stampOf, contractChanges, changesNote, contractNote
- contractCheck (task runner, before a coder turn)
- waveContracts (validates a wave's `contracts` param, `core` first)
- decisionsFactText / decisionsOfFact, waveContractName

Invariants:
- Apply and every contractCheck run under withContractsLock so a change is announced once
- An orchestrated wave's tasks get the new stamp silently; its orchestrator is told via the `contract` event, never the writer
- A change that only adds reports no done tasks
- Plan contracts sort before wave- contracts, each by name (prompt cache stability)

Facts:
- Documents are read straight from files since memory-store exports no document read
- A contract the store lacks is created by apply; a `write_doc` creates a single document contract

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Imported by

- [`src/actions/actions-contracts.ts`](../actions/actions-contracts.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/orchestrator.ts`](orchestrator.ts.md)
- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-task-start.ts`](wave-task-start.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`CONTRACT_DIR`](#interface-CONTRACT_DIR) | constant | ×4 | ×4 |  | `src/wave/contracts.ts:32` |
| [`ContractChange`](#interface-ContractChange) | type | ×3 | ×4 | One changed part of a contract: a whole fact or document, or the lines of it that differ. | `src/wave/contracts.ts:178-187` |
| [`contractsByStability`](#interface-contractsByStability) | function | ×3 | ×4 | The plan's contracts by name, then the wave contracts by name: a wave's own contract changes during the wave, and name… | `src/wave/contracts.ts:134-140` |
| [`readContract`](#interface-readContract) | function | ×3 | ×4 | The facts of the contract `name` (path -> text); an empty map when it does not exist, an error when it cannot be read. | `src/wave/contracts.ts:98-119` |
| [`waveContractName`](#interface-waveContractName) | function | ×3 | ×3 | The contract of the wave's own decisions and file ownership: `wave-` + its tag in the contract alphabet. | `src/wave/contracts.ts:491-493` |
| [`writeWaveContract`](#interface-writeWaveContract) | function | ×2 | ×2 | The orchestrator's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; the wave lists it… | `src/wave/contracts.ts:496-501` |
| [`ContractFacts`](#interface-ContractFacts) | type | ×1 | ×1 | A contract's facts: path in the store -> text. | `src/wave/contracts.ts:38` |
| [`WaveDecision`](#interface-WaveDecision) | type | ×1 | ×3 | One decision of a wave's contract fact `decisions`, with the reason a later reader needs not to undo it. | `src/wave/contracts.ts:41` |
| [`applyContract`](#interface-applyContract) | function | ×1 | ×1 | `contracts.apply`: one memory-store op on one fact of the contract `name` of the store `plan`, under the contracts… | `src/wave/contracts.ts:451-468` |
| [`changesNote`](#interface-changesNote) | function | ×1 | ×1 | The changed parts, each with its old and new text, under `firstLine`. | `src/wave/contracts.ts:194-201` |
| [`contractChanges`](#interface-contractChanges) | function | ×1 | ×1 | The parts that differ between `before` and `after`: whole facts added or gone, else runs of a line diff. | `src/wave/contracts.ts:210-219` |
| [`contractCheck`](#interface-contractCheck) | function | ×1 | ×1 | The task runner's look before a coder turn of the task in session `sessionId`: the follow-ups left on its record and… | `src/wave/contracts.ts:341-372` |
| [`contractKind`](#interface-contractKind) | function | ×1 | ×1 | Whether the contract `name` is a directory of facts, one document, or does not exist (null). | `src/wave/contracts.ts:72-75` |
| [`contractNote`](#interface-contractNote) | function | ×1 | ×1 |  | `src/wave/contracts.ts:189-191` |
| [`contractsForLaunch`](#interface-contractsForLaunch) | function | ×1 | ×1 | What a task's launch needs of its contracts: the prefix of its first message and a stamp per contract read. | `src/wave/contracts.ts:161-175` |
| [`decisionsFactText`](#interface-decisionsFactText) | function | ×1 | ×1 | The text of a wave contract's `decisions` fact: `- &lt;decision>` then `  Why: &lt;reason>` per entry. | `src/wave/contracts.ts:47-51` |
| [`decisionsOfFact`](#interface-decisionsOfFact) | function | ×1 | ×1 | The decision texts of a `decisions` fact written by `decisionsFactText`, without their reasons. | `src/wave/contracts.ts:54-57` |
| [`onlyAdds`](#interface-onlyAdds) | function | ×1 | ×1 | Whether every change only adds text (a change whose old text is not known is no addition). | `src/wave/contracts.ts:271-273` |
| [`stampOf`](#interface-stampOf) | function | ×1 | ×1 |  | `src/wave/contracts.ts:125-128` |
| [`waveContracts`](#interface-waveContracts) | function | ×1 | ×1 | The contracts of a wave declared with `contracts` (undefined: none, nothing is read). `core` comes first when the store… | `src/wave/contracts.ts:393-406` |
| [`withContractsLock`](#interface-withContractsLock) | function | ×1 | ×1 | Runs `act` holding the contracts lock (waits for another holder up to `LOCK_WAIT_MS`). | `src/wave/contracts.ts:276-278` |
| [`writePlanContract`](#interface-writePlanContract) | function | ×1 | ×1 | The architect's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; no wave lists it. | `src/wave/contracts.ts:504-506` |
| [`AppliedContract`](#interface-AppliedContract) | type | ×0 | ×0 | What `contracts.apply` answers: the changed parts, the fact an op added or edited, and who was told. | `src/wave/contracts.ts:377-387` |
| [`WAVE_CONTRACT_PREFIX`](#interface-WAVE_CONTRACT_PREFIX) | constant | ×0 | ×0 |  | `src/wave/contracts.ts:33` |
| [`contractsPrefix`](#interface-contractsPrefix) | function | ×0 | ×0 | The contracts part of a coder's first message: the referenced facts in full, the wave's other contracts with their read… | `src/wave/contracts.ts:143-158` |
| [`isContractName`](#interface-isContractName) | function | ×0 | ×0 |  | `src/wave/contracts.ts:59-61` |
| [`reportContractChange`](#interface-reportContractChange) | function | ×0 | ×0 | Logs a changed contract on every open wave of `store` listing it. | `src/wave/contracts.ts:290-334` |

<a id="interface-CONTRACT_DIR"></a>

**`CONTRACT_DIR`** · `src/wave/contracts.ts:32` · constant · ×4 files · ×4 uses

```ts
export const CONTRACT_DIR
```

<a id="interface-ContractChange"></a>

**`ContractChange`** · `src/wave/contracts.ts:178-187` · type · ×3 files · ×4 uses

```ts
export type ContractChange
```

One changed part of a contract: a whole fact or document, or the lines of it that differ.

<a id="interface-contractsByStability"></a>

**`contractsByStability`** · `src/wave/contracts.ts:134-140` · function · ×3 files · ×4 uses

```ts
export function contractsByStability(names: readonly string[]): string[]
```

The plan's contracts by name, then the wave contracts by name: a wave's own contract changes during the wave, and
name order renders the same bytes for the same contracts (the prompt cache).

<a id="interface-readContract"></a>

**`readContract`** · `src/wave/contracts.ts:98-119` · function · ×3 files · ×4 uses

```ts
export async function readContract(store: string, name: string, withIds = false): Promise<ContractFacts>
```

The facts of the contract `name` (path -> text); an empty map when it does not exist, an error when it cannot be read.

<a id="interface-waveContractName"></a>

**`waveContractName`** · `src/wave/contracts.ts:491-493` · function · ×3 files · ×3 uses

```ts
export function waveContractName(tag: string): string
```

The contract of the wave's own decisions and file ownership: `wave-` + its tag in the contract alphabet.

<a id="interface-writeWaveContract"></a>

**`writeWaveContract`** · `src/wave/contracts.ts:496-501` · function · ×2 files · ×2 uses

```ts
export async function writeWaveContract(waveId: string, plan: string, name: string, op: unknown): Promise<AppliedContract>
```

The orchestrator's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; the wave lists it from then on.

<a id="interface-ContractFacts"></a>

**`ContractFacts`** · `src/wave/contracts.ts:38` · type · ×1 files · ×1 uses

```ts
export type ContractFacts
```

A contract's facts: path in the store -> text.

<a id="interface-WaveDecision"></a>

**`WaveDecision`** · `src/wave/contracts.ts:41` · type · ×1 files · ×3 uses

```ts
export type WaveDecision
```

One decision of a wave's contract fact `decisions`, with the reason a later reader needs not to undo it.

<a id="interface-applyContract"></a>

**`applyContract`** · `src/wave/contracts.ts:451-468` · function · ×1 files · ×1 uses

```ts
export async function applyContract(plan: string, name: string, op: unknown, author: { by?: string; orchestrator?: string }): Promise<AppliedContract>
```

`contracts.apply`: one memory-store op on one fact of the contract `name` of the store `plan`, under the contracts
lock; a contract the store lacks is created. The waves listing it are told (`reportContractChange`).

<a id="interface-changesNote"></a>

**`changesNote`** · `src/wave/contracts.ts:194-201` · function · ×1 files · ×1 uses

```ts
export function changesNote(firstLine: string, changes: readonly ContractChange[]): string
```

The changed parts, each with its old and new text, under `firstLine`.

<a id="interface-contractChanges"></a>

**`contractChanges`** · `src/wave/contracts.ts:210-219` · function · ×1 files · ×1 uses

```ts
export function contractChanges(before: ContractFacts, after: ContractFacts): ContractChange[]
```

The parts that differ between `before` and `after`: whole facts added or gone, else runs of a line diff.

<a id="interface-contractCheck"></a>

**`contractCheck`** · `src/wave/contracts.ts:341-372` · function · ×1 files · ×1 uses

```ts
export async function contractCheck(sessionId: string): Promise<string | null>
```

The task runner's look before a coder turn of the task in session `sessionId`: the follow-ups left on its record and
one per contract whose stamp differs from the store's now (the facts that differ, their old text not known). Stores
the new stamps and clears the notes. Null when nothing changed or the task has no contracts.

<a id="interface-contractKind"></a>

**`contractKind`** · `src/wave/contracts.ts:72-75` · function · ×1 files · ×1 uses

```ts
export async function contractKind(store: string, name: string): Promise<"facts" | "document" | null>
```

Whether the contract `name` is a directory of facts, one document, or does not exist (null).

<a id="interface-contractNote"></a>

**`contractNote`** · `src/wave/contracts.ts:189-191` · function · ×1 files · ×1 uses

```ts
export function contractNote(name: string, changes: readonly ContractChange[]): string
```

<a id="interface-contractsForLaunch"></a>

**`contractsForLaunch`** · `src/wave/contracts.ts:161-175` · function · ×1 files · ×1 uses

```ts
export async function contractsForLaunch(store: string, names: readonly string[], refs: readonly ContractRef[]): Promise<{ prefix: string; stamps: Record<string, ContractStamp> }>
```

What a task's launch needs of its contracts: the prefix of its first message and a stamp per contract read.

<a id="interface-decisionsFactText"></a>

**`decisionsFactText`** · `src/wave/contracts.ts:47-51` · function · ×1 files · ×1 uses

```ts
export function decisionsFactText(entries: readonly WaveDecision[]): string
```

The text of a wave contract's `decisions` fact: `- <decision>` then `  Why: <reason>` per entry.

<a id="interface-decisionsOfFact"></a>

**`decisionsOfFact`** · `src/wave/contracts.ts:54-57` · function · ×1 files · ×1 uses

```ts
export function decisionsOfFact(text: string): string[]
```

The decision texts of a `decisions` fact written by `decisionsFactText`, without their reasons.

<a id="interface-onlyAdds"></a>

**`onlyAdds`** · `src/wave/contracts.ts:271-273` · function · ×1 files · ×1 uses

```ts
export function onlyAdds(changes: readonly ContractChange[]): boolean
```

Whether every change only adds text (a change whose old text is not known is no addition).

<a id="interface-stampOf"></a>

**`stampOf`** · `src/wave/contracts.ts:125-128` · function · ×1 files · ×1 uses

```ts
export function stampOf(facts: ContractFacts): ContractStamp
```

<a id="interface-waveContracts"></a>

**`waveContracts`** · `src/wave/contracts.ts:393-406` · function · ×1 files · ×1 uses

```ts
export async function waveContracts(plan: string | undefined, raw: string[] | undefined): Promise<string[] | undefined>
```

The contracts of a wave declared with `contracts` (undefined: none, nothing is read). `core` comes first when the store
holds it. Throws `invalid` for a bad name or no `plan`, `refused` for an unknown contract.

<a id="interface-withContractsLock"></a>

**`withContractsLock`** · `src/wave/contracts.ts:276-278` · function · ×1 files · ×1 uses

```ts
export async function withContractsLock<T>(act: () => Promise<T>): Promise<T>
```

Runs `act` holding the contracts lock (waits for another holder up to `LOCK_WAIT_MS`).

<a id="interface-writePlanContract"></a>

**`writePlanContract`** · `src/wave/contracts.ts:504-506` · function · ×1 files · ×1 uses

```ts
export async function writePlanContract(plan: string, name: string, op: unknown): Promise<AppliedContract>
```

The architect's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; no wave lists it.

<a id="interface-AppliedContract"></a>

**`AppliedContract`** · `src/wave/contracts.ts:377-387` · type · ×0 files · ×0 uses

```ts
export type AppliedContract
```

What `contracts.apply` answers: the changed parts, the fact an op added or edited, and who was told.

<a id="interface-WAVE_CONTRACT_PREFIX"></a>

**`WAVE_CONTRACT_PREFIX`** · `src/wave/contracts.ts:33` · constant · ×0 files · ×0 uses

```ts
export const WAVE_CONTRACT_PREFIX
```

<a id="interface-contractsPrefix"></a>

**`contractsPrefix`** · `src/wave/contracts.ts:143-158` · function · ×0 files · ×0 uses

```ts
export function contractsPrefix(store: string, contracts: ReadonlyMap<string, ContractFacts>, refs: readonly ContractRef[]): string
```

The contracts part of a coder's first message: the referenced facts in full, the wave's other contracts with their read command.

<a id="interface-isContractName"></a>

**`isContractName`** · `src/wave/contracts.ts:59-61` · function · ×0 files · ×0 uses

```ts
export function isContractName(name: string): boolean
```

<a id="interface-reportContractChange"></a>

**`reportContractChange`** · `src/wave/contracts.ts:290-334` · function · ×0 files · ×0 uses

```ts
export async function reportContractChange(
  store: string,
  name: string,
  changes: ContractChange[],
  stamp: ContractStamp,
  author: { by?: string; orchestrator?: string },
  tell: (record: TaskRecord, state: string) => Promise<boolean>,
): Promise<{ notified: Listed[]; kept: Listed[]; done: Listed[]; orchestrators: ToldOrchestrator[] }>
```

Logs a changed contract on every open wave of `store` listing it.
- An orchestrated wave: its tasks' records get `stamp` silently, its orchestrator reads the event at its next turn
  (listed in `orchestrators` and poked when building, unless it wrote the change)
- A wave declared with tasks: `done` tasks are reported unless the change only adds, another started one not
  cancelled goes to `tell` (true: notified, false: kept)
