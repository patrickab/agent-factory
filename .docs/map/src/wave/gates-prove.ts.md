# `src/wave/gates-prove.ts`

Gate proof: merge_gates run on a branch tip in a detached job so a target is known green before a wave declares on it.

Records a proof as a memory-store Log (`proofs/<id>.jsonl`: an `add` declaration then one `end` event), runs it as a detached job (this file is its own runner entry), and offers views, lookups and reuse (`baseProof`). The runner makes a worktree at the commit, links the proof's cross-repository dependencies into it, runs after_create and merge_gates in full (no FACTORY_BASE nor FACTORY_CHANGED, contract task-gate-env), removes the worktree, records the end, then pokes the waves it concerns.

Consumes:
- src/base/job.ts (startJob, readJob, runJob, jobsOf) for lifecycle
- task/gates.ts runGates and GateStep; base/config loadTaskFiles, runAfterCreate
- base/dependency-checkouts linkDependencies; SlotDependencies type from pool/pi-slots-folder
- wave-store listWaves/pokeWave; wave-record isBlockedByGates
- base/git worktree helpers

Provides:
- proofView, findProof, proofsOf, proofsOfCommit, proofRests, proofNeedsAttention
- startProof, proveBranch (gates.prove, no dependencies), baseProof (null when tip known green); both take `dependencies: SlotDependencies | null`
- failingProof, redProof, runProof
- ProofView/ProofDeclaration/ProofStep/ProofState types

Invariants:
- Without an `end`, a proof is running while its runner holds `<id>.runner.lock`, else interrupted
- A runner stopped by signal records no end
- The worktree is removed (forced) before the end is written
- A step failing then passing on its rerun makes the proof `flaky`, not failing
- baseProof returns null when the repo has no merge_gates or a wave's merge produced the commit; it reuses a passed/flaky/running proof of the commit, whatever dependencies it was started with
- merge_gates of a proof never see FACTORY_BASE or FACTORY_CHANGED
- A proof's gate run is recorded as a gate fact of kind `proof` with wave, plan and task null
- The proof's dependencies live in its record's `add` (nullable json field `dependencies`), not in ProofDeclaration/ProofView; a record without the field reads as none
- The pokes happen after the end is written and before the runner lock is released

State:
- `<factoryHome>/proofs/<id>.jsonl`, `<id>.runner.lock`, `<id>.log`, `<id>.failing.log`

Facts:
- Ending pokes non-final waves whose `proof` is this id, and one ended wave per plan whose target is the proof's branch (landing waits for it)
- A passing (or flaky) end also pokes every wave of the repository blocked by gates; whether it descends from the proven branch is judged by the wave's runner (retryOnGreenTarget), since a plan's target lies above wave
- import.meta.main block runs runJob when executed as the runner

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/dependency-checkouts.ts`](../base/dependency-checkouts.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Imported by

- [`src/actions/actions-gates.ts`](../actions/actions-gates.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)
- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-retry.ts`](wave-retry.ts.md)
- [`src/wave/wave-wait.ts`](wave-wait.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ProofView`](#interface-ProofView) | interface | ×5 | ×7 |  | `src/wave/gates-prove.ts:54-64` |
| [`proofView`](#interface-proofView) | function | ×5 | ×6 |  | `src/wave/gates-prove.ts:112-114` |
| [`baseProof`](#interface-baseProof) | function | ×4 | ×4 | The proof the tasks of a wave on `commit` wait for, null when the tip is known green without one: it has no… | `src/wave/gates-prove.ts:200-209` |
| [`proofNeedsAttention`](#interface-proofNeedsAttention) | function | ×2 | ×3 | It waits for the supervisor: `failing` or interrupted. | `src/wave/gates-prove.ts:147-149` |
| [`proofRests`](#interface-proofRests) | function | ×2 | ×2 | It ends no more by itself: ended, or interrupted. | `src/wave/gates-prove.ts:142-144` |
| [`redProof`](#interface-redProof) | function | ×2 | ×2 | The latest failing proof of `commit` in `repo` while no proof of it passed or runs (`baseProof` would start one). | `src/wave/gates-prove.ts:227-231` |
| [`failingProof`](#interface-failingProof) | function | ×1 | ×1 | The latest failing proof of `commit` in `repo`, if one ended. | `src/wave/gates-prove.ts:222-224` |
| [`findProof`](#interface-findProof) | function | ×1 | ×1 | The proof whose id is `id` or starts with it. | `src/wave/gates-prove.ts:137-139` |
| [`proofsDir`](#interface-proofsDir) | function | ×1 | ×1 |  | `src/wave/gates-prove.ts:68-70` |
| [`proofsOf`](#interface-proofsOf) | function | ×1 | ×1 | The views of the proofs Pi session `origin` declared. | `src/wave/gates-prove.ts:152-154` |
| [`proofsOfCommit`](#interface-proofsOfCommit) | function | ×1 | ×1 |  | `src/wave/gates-prove.ts:211-214` |
| [`proveBranch`](#interface-proveBranch) | function | ×1 | ×1 | `gates.prove`: a proof of `branch`'s tip in `repo` started; answers its view. | `src/wave/gates-prove.ts:189-193` |
| [`ProofDeclaration`](#interface-ProofDeclaration) | interface | ×0 | ×0 |  | `src/wave/gates-prove.ts:35-44` |
| [`ProofState`](#interface-ProofState) | type | ×0 | ×0 |  | `src/wave/gates-prove.ts:33` |
| [`ProofStep`](#interface-ProofStep) | interface | ×0 | ×0 |  | `src/wave/gates-prove.ts:46-52` |
| [`failingLogPath`](#interface-failingLogPath) | constant | ×0 | ×0 |  | `src/wave/gates-prove.ts:73` |
| [`runProof`](#interface-runProof) | function | ×0 | ×0 | Runs proof `id`: worktree, `after_create`, `merge_gates`, then removes the worktree and records the end. A runner… | `src/wave/gates-prove.ts:251-310` |
| [`startProof`](#interface-startProof) | function | ×0 | ×0 | Starts a proof of `branch`'s tip `commit` in `repo` whose worktree links `dependencies` (null: none); its runner pokes… | `src/wave/gates-prove.ts:171-186` |

<a id="interface-ProofView"></a>

**`ProofView`** · `src/wave/gates-prove.ts:54-64` · interface · ×5 files · ×7 uses

```ts
export interface ProofView extends ProofDeclaration
```

<a id="interface-proofView"></a>

**`proofView`** · `src/wave/gates-prove.ts:112-114` · function · ×5 files · ×6 uses

```ts
export async function proofView(id: string): Promise<ProofView>
```

<a id="interface-baseProof"></a>

**`baseProof`** · `src/wave/gates-prove.ts:200-209` · function · ×4 files · ×4 uses

```ts
export async function baseProof(repo: string, branch: string, commit: string, origin: string | null, dependencies: SlotDependencies | null, env: RunnerEnv): Promise<string | null>
```

The proof the tasks of a wave on `commit` wait for, null when the tip is known green without one: it has no
`merge_gates`, or a wave's merge produced it. A passed, flaky or running proof of the tip is reused, else one starts
with `dependencies` linked into its worktree (null: none).

<a id="interface-proofNeedsAttention"></a>

**`proofNeedsAttention`** · `src/wave/gates-prove.ts:147-149` · function · ×2 files · ×3 uses

```ts
export function proofNeedsAttention(view: ProofView): boolean
```

It waits for the supervisor: `failing` or interrupted.

<a id="interface-proofRests"></a>

**`proofRests`** · `src/wave/gates-prove.ts:142-144` · function · ×2 files · ×2 uses

```ts
export function proofRests(view: ProofView): boolean
```

It ends no more by itself: ended, or interrupted.

<a id="interface-redProof"></a>

**`redProof`** · `src/wave/gates-prove.ts:227-231` · function · ×2 files · ×2 uses

```ts
export async function redProof(repo: string, commit: string): Promise<ProofView | undefined>
```

The latest failing proof of `commit` in `repo` while no proof of it passed or runs (`baseProof` would start one).

<a id="interface-failingProof"></a>

**`failingProof`** · `src/wave/gates-prove.ts:222-224` · function · ×1 files · ×1 uses

```ts
export async function failingProof(repo: string, commit: string): Promise<ProofView | undefined>
```

The latest failing proof of `commit` in `repo`, if one ended.

<a id="interface-findProof"></a>

**`findProof`** · `src/wave/gates-prove.ts:137-139` · function · ×1 files · ×1 uses

```ts
export async function findProof(id: string): Promise<string>
```

The proof whose id is `id` or starts with it.

<a id="interface-proofsDir"></a>

**`proofsDir`** · `src/wave/gates-prove.ts:68-70` · function · ×1 files · ×1 uses

```ts
export function proofsDir(): string
```

<a id="interface-proofsOf"></a>

**`proofsOf`** · `src/wave/gates-prove.ts:152-154` · function · ×1 files · ×1 uses

```ts
export async function proofsOf(origin: string): Promise<ProofView[]>
```

The views of the proofs Pi session `origin` declared.

<a id="interface-proofsOfCommit"></a>

**`proofsOfCommit`** · `src/wave/gates-prove.ts:211-214` · function · ×1 files · ×1 uses

```ts
export async function proofsOfCommit(repo: string, commit: string): Promise<ProofView[]>
```

<a id="interface-proveBranch"></a>

**`proveBranch`** · `src/wave/gates-prove.ts:189-193` · function · ×1 files · ×1 uses

```ts
export async function proveBranch(repo: string, branch: string, origin: string | null, env: RunnerEnv): Promise<ProofView>
```

`gates.prove`: a proof of `branch`'s tip in `repo` started; answers its view.

<a id="interface-ProofDeclaration"></a>

**`ProofDeclaration`** · `src/wave/gates-prove.ts:35-44` · interface · ×0 files · ×0 uses

```ts
export interface ProofDeclaration
```

<a id="interface-ProofState"></a>

**`ProofState`** · `src/wave/gates-prove.ts:33` · type · ×0 files · ×0 uses

```ts
export type ProofState
```

<a id="interface-ProofStep"></a>

**`ProofStep`** · `src/wave/gates-prove.ts:46-52` · interface · ×0 files · ×0 uses

```ts
export interface ProofStep
```

<a id="interface-failingLogPath"></a>

**`failingLogPath`** · `src/wave/gates-prove.ts:73` · constant · ×0 files · ×0 uses

```ts
export const failingLogPath
```

<a id="interface-runProof"></a>

**`runProof`** · `src/wave/gates-prove.ts:251-310` · function · ×0 files · ×0 uses

```ts
export async function runProof(id: string): Promise<void>
```

Runs proof `id`: worktree, `after_create`, `merge_gates`, then removes the worktree and records the end. A runner
stopped by a signal records no end: the proof reads as interrupted.

<a id="interface-startProof"></a>

**`startProof`** · `src/wave/gates-prove.ts:171-186` · function · ×0 files · ×0 uses

```ts
export async function startProof(repo: string, branch: string, commit: string, origin: string | null, dependencies: SlotDependencies | null, env: RunnerEnv): Promise<string>
```

Starts a proof of `branch`'s tip `commit` in `repo` whose worktree links `dependencies` (null: none); its runner pokes
the waves waiting for it when it ends.
