# `src/wave/gates-prove.ts`

Gate proof: merge_gates run on a branch tip in a detached job so a target is known green before a wave declares on it.

Records a proof as a memory-store Log (`proofs/<id>.jsonl`: an `add` declaration then one `end` event), runs it as a detached job (this file is its own runner entry), and offers views, lookups and reuse (`baseProof`). The runner makes a worktree at the commit, runs after_create and merge_gates in full (no FACTORY_BASE nor FACTORY_CHANGED, contract task-gate-env), removes the worktree, records the end, then pokes waves waiting on it.

Consumes:
- src/base/job.ts (startJob, readJob, runJob, jobsOf) for lifecycle
- task/gates.ts runGates and GateStep; base/config loadTaskFiles, runAfterCreate
- wave-store listWaves/pokeWave
- base/git worktree helpers

Provides:
- proofView, findProof, proofsOf, proofRests, proofNeedsAttention
- startProof, proveBranch (gates.prove), baseProof (null when tip known green)
- failingProof, redProof, runProof
- ProofView/ProofDeclaration/ProofStep/ProofState types

Invariants:
- Without an `end`, a proof is running while its runner holds `<id>.runner.lock`, else interrupted
- A runner stopped by signal records no end
- The worktree is removed (forced) before the end is written
- A step failing then passing on its rerun makes the proof `flaky`, not failing
- baseProof returns null when the repo has no merge_gates or a wave's merge produced the commit; it reuses a passed/flaky/running proof of the commit
- merge_gates of a proof never see FACTORY_BASE or FACTORY_CHANGED
- A proof's gate run is recorded as a gate fact of kind `proof` with wave, plan and task null

State:
- `<factoryHome>/proofs/<id>.jsonl`, `<id>.runner.lock`, `<id>.log`, `<id>.failing.log`

Facts:
- Ending pokes non-final waves whose `proof` is this id, and one ended wave per plan whose target is the proof's branch (landing waits for it)
- import.meta.main block runs runJob when executed as the runner

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Imported by

- [`src/actions/actions-gates.ts`](../actions/actions-gates.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)
- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-wait.ts`](wave-wait.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ProofView`](#interface-ProofView) | interface | ×4 | ×6 |  | `src/wave/gates-prove.ts:49-59` |
| [`proofView`](#interface-proofView) | function | ×4 | ×5 |  | `src/wave/gates-prove.ts:106-108` |
| [`baseProof`](#interface-baseProof) | function | ×3 | ×3 | The proof the tasks of a wave on `commit` wait for, null when the tip is known green without one: it has no… | `src/wave/gates-prove.ts:190-199` |
| [`proofNeedsAttention`](#interface-proofNeedsAttention) | function | ×2 | ×3 | It waits for the supervisor: `failing` or interrupted. | `src/wave/gates-prove.ts:141-143` |
| [`proofRests`](#interface-proofRests) | function | ×2 | ×2 | It ends no more by itself: ended, or interrupted. | `src/wave/gates-prove.ts:136-138` |
| [`failingProof`](#interface-failingProof) | function | ×1 | ×1 | The latest failing proof of `commit` in `repo`, if one ended. | `src/wave/gates-prove.ts:212-214` |
| [`findProof`](#interface-findProof) | function | ×1 | ×1 | The proof whose id is `id` or starts with it. | `src/wave/gates-prove.ts:131-133` |
| [`proofsDir`](#interface-proofsDir) | function | ×1 | ×1 |  | `src/wave/gates-prove.ts:63-65` |
| [`proofsOf`](#interface-proofsOf) | function | ×1 | ×1 | The views of the proofs Pi session `origin` declared. | `src/wave/gates-prove.ts:146-148` |
| [`proveBranch`](#interface-proveBranch) | function | ×1 | ×1 | `gates.prove`: a proof of `branch`'s tip in `repo` started; answers its view. | `src/wave/gates-prove.ts:180-184` |
| [`redProof`](#interface-redProof) | function | ×1 | ×1 | The latest failing proof of `commit` in `repo` while no proof of it passed or runs (`baseProof` would start one). | `src/wave/gates-prove.ts:217-221` |
| [`ProofDeclaration`](#interface-ProofDeclaration) | interface | ×0 | ×0 |  | `src/wave/gates-prove.ts:30-39` |
| [`ProofState`](#interface-ProofState) | type | ×0 | ×0 |  | `src/wave/gates-prove.ts:28` |
| [`ProofStep`](#interface-ProofStep) | interface | ×0 | ×0 |  | `src/wave/gates-prove.ts:41-47` |
| [`failingLogPath`](#interface-failingLogPath) | constant | ×0 | ×0 |  | `src/wave/gates-prove.ts:68` |
| [`runProof`](#interface-runProof) | function | ×0 | ×0 | Runs proof `id`: worktree, `after_create`, `merge_gates`, then removes the worktree and records the end. A runner… | `src/wave/gates-prove.ts:241-295` |
| [`startProof`](#interface-startProof) | function | ×0 | ×0 | Starts a proof of `branch`'s tip `commit` in `repo`; its runner pokes the waves waiting for it when it ends. | `src/wave/gates-prove.ts:162-177` |

<a id="interface-ProofView"></a>

**`ProofView`** · `src/wave/gates-prove.ts:49-59` · interface · ×4 files · ×6 uses

```ts
export interface ProofView extends ProofDeclaration
```

<a id="interface-proofView"></a>

**`proofView`** · `src/wave/gates-prove.ts:106-108` · function · ×4 files · ×5 uses

```ts
export async function proofView(id: string): Promise<ProofView>
```

<a id="interface-baseProof"></a>

**`baseProof`** · `src/wave/gates-prove.ts:190-199` · function · ×3 files · ×3 uses

```ts
export async function baseProof(repo: string, branch: string, commit: string, origin: string | null, env: RunnerEnv): Promise<string | null>
```

The proof the tasks of a wave on `commit` wait for, null when the tip is known green without one: it has no
`merge_gates`, or a wave's merge produced it. A passed, flaky or running proof of the tip is reused, else one starts.

<a id="interface-proofNeedsAttention"></a>

**`proofNeedsAttention`** · `src/wave/gates-prove.ts:141-143` · function · ×2 files · ×3 uses

```ts
export function proofNeedsAttention(view: ProofView): boolean
```

It waits for the supervisor: `failing` or interrupted.

<a id="interface-proofRests"></a>

**`proofRests`** · `src/wave/gates-prove.ts:136-138` · function · ×2 files · ×2 uses

```ts
export function proofRests(view: ProofView): boolean
```

It ends no more by itself: ended, or interrupted.

<a id="interface-failingProof"></a>

**`failingProof`** · `src/wave/gates-prove.ts:212-214` · function · ×1 files · ×1 uses

```ts
export async function failingProof(repo: string, commit: string): Promise<ProofView | undefined>
```

The latest failing proof of `commit` in `repo`, if one ended.

<a id="interface-findProof"></a>

**`findProof`** · `src/wave/gates-prove.ts:131-133` · function · ×1 files · ×1 uses

```ts
export async function findProof(id: string): Promise<string>
```

The proof whose id is `id` or starts with it.

<a id="interface-proofsDir"></a>

**`proofsDir`** · `src/wave/gates-prove.ts:63-65` · function · ×1 files · ×1 uses

```ts
export function proofsDir(): string
```

<a id="interface-proofsOf"></a>

**`proofsOf`** · `src/wave/gates-prove.ts:146-148` · function · ×1 files · ×1 uses

```ts
export async function proofsOf(origin: string): Promise<ProofView[]>
```

The views of the proofs Pi session `origin` declared.

<a id="interface-proveBranch"></a>

**`proveBranch`** · `src/wave/gates-prove.ts:180-184` · function · ×1 files · ×1 uses

```ts
export async function proveBranch(repo: string, branch: string, origin: string | null, env: RunnerEnv): Promise<ProofView>
```

`gates.prove`: a proof of `branch`'s tip in `repo` started; answers its view.

<a id="interface-redProof"></a>

**`redProof`** · `src/wave/gates-prove.ts:217-221` · function · ×1 files · ×1 uses

```ts
export async function redProof(repo: string, commit: string): Promise<ProofView | undefined>
```

The latest failing proof of `commit` in `repo` while no proof of it passed or runs (`baseProof` would start one).

<a id="interface-ProofDeclaration"></a>

**`ProofDeclaration`** · `src/wave/gates-prove.ts:30-39` · interface · ×0 files · ×0 uses

```ts
export interface ProofDeclaration
```

<a id="interface-ProofState"></a>

**`ProofState`** · `src/wave/gates-prove.ts:28` · type · ×0 files · ×0 uses

```ts
export type ProofState
```

<a id="interface-ProofStep"></a>

**`ProofStep`** · `src/wave/gates-prove.ts:41-47` · interface · ×0 files · ×0 uses

```ts
export interface ProofStep
```

<a id="interface-failingLogPath"></a>

**`failingLogPath`** · `src/wave/gates-prove.ts:68` · constant · ×0 files · ×0 uses

```ts
export const failingLogPath
```

<a id="interface-runProof"></a>

**`runProof`** · `src/wave/gates-prove.ts:241-295` · function · ×0 files · ×0 uses

```ts
export async function runProof(id: string): Promise<void>
```

Runs proof `id`: worktree, `after_create`, `merge_gates`, then removes the worktree and records the end. A runner
stopped by a signal records no end: the proof reads as interrupted.

<a id="interface-startProof"></a>

**`startProof`** · `src/wave/gates-prove.ts:162-177` · function · ×0 files · ×0 uses

```ts
export async function startProof(repo: string, branch: string, commit: string, origin: string | null, env: RunnerEnv): Promise<string>
```

Starts a proof of `branch`'s tip `commit` in `repo`; its runner pokes the waves waiting for it when it ends.
