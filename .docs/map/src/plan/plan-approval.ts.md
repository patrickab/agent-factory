# `src/plan/plan-approval.ts`

Starts an approved plan: plan stores, one wave per ready specification, goal updates, stuck notice; guards spec edits.

`startApprovedPlan` (idempotent, under an `approval-<repo>-<plan>` lock) takes an approved plan record and its specifications, checks it is startable (not a reserved name, has specifications, no open questions on the ideas, no missing links, conventional titles, no builds-on cycle, stores not owned by others), creates a plan store per repository (recording its spec inputs), waits for a pending architect (starting it), declares waves in passes for specifications whose builds-on waves are ready (with their cross-repository dependencies), notes unlinked specifications, updates goals/titles of waves that still take one, and notes the supervisor when the plan is stuck. `performUserCall` runs a user op on a brainstorm record as the calling session, then starts the approval; `requireSpecificationEditable` refuses edits of a specification whose wave is reviewing/merging/merged. Triggers: brainstorm writes, architect done turns, after a landing, and after every final plan wave (the wave runner's plan stage, `landFinishedPlan`).

Consumes:
- brainstorm.ts findBrainstorm, lookBrainstorm, sessionsOf; brainstorm-graph.ts recordGraph
- plan-store.ts createPlanStore, lastEndedWave, planSpecificationOf, specificationMarkdown, WAVE_PLAN_STEPS; plan-state.ts readPlanState (a dependency store's branch, target, plan)
- task/land-hook.ts pushPlanBranch (push of a dependency's plan branch to its target's upstream); base/config.ts loadTaskFiles (factory.yaml at the plan branch tip)
- architect.ts architectPending, startArchitect, architectContracts
- wave/wave-declare.ts declareWave, wave-update.ts updateWave, wave-store.ts listWaves, noteToSupervisor, storeDependencies
- git merge-base --is-ancestor in a dependency's repository to pick the newest commit
- base/lock.ts withLock; base/card.ts card
- base/run-facts.ts recordRunFact, appendToolFailure (contract run-facts PlanSpecInputs)
- git ls-files of the store's repository and repo-map noteStates

Provides:
- startApprovedPlan(brainstormRepo, planName, context): { declared, updated, waiting } (tags, tags, specification ids)
- performUserCall(brainstorm, record, call, context): context.origin is required
- requireSpecificationEditable(brainstorm, id)
- approvalPlanName(record, item)

Invariants:
- Every refusal is checked before anything is created
- A builds-on dependency is ready: same repository when its wave is not cancelled (ordered by `after`); another repository when its wave is merged (into that repository's plan branch), without waiting for that store to land
- A new specification wave's `dependencies` (contract dependency-checkouts): per other repository, the newest of the store's current dependency (`storeDependencies`) and the merged commits of the specifications of that repository it builds on; the store's dependencies on repositories it does not build on are kept too; diverged commits throw `failed`; a merged wave without a merge record adds no dependency
- A plan wave's goal is rendered only by `waveGoal` (specification markdown plus a 'Builds on other repositories' section, one bullet per cross-repo builds-on with a wave: `.deps/<repo dir>` path, repository, commit, pushed ref), from the wave's fixed dependencies at declaration and update alike, so an unchanged plan updates no goal
- A builds-on without a commit among the wave's dependencies (a wave declared before dependencies, or no merge record) renders commit none and no push
- A cross-repo dependency's plan branch is pushed at most once per commit (`pushedPlanBranch`); its outcome line is kept and every later render reads it, so the goal stays deterministic
- A failed or skipped push (push: false, no upstream, refused) never blocks the dependent wave: the goal names the reason
- Stuck notice: waiting specifications, every store architected, every wave of the plan's stores final -> one `plan_failed` note with an attention plan card on the wave that ended last (`lastEndedWave`); no wave, no note; a note of identical text on that wave suppresses a repeat
- performUserCall refuses (`refused`) an edit or purge of a record whose `sessions` names other sessions only
- A store whose architect is pending gets no wave yet; its architect runs the approval again after a done turn
- A plan that fails to start after a user write keeps the item written; the error says so
- A wave takes a new goal unless final, closed or reviewing
- One spec_inputs fact per plan store, written only when the approval creates the store; a failure to measure or write it is a factory tool failure

State:
- Kept push outcome of a dependency plan branch: `<memory store root>/<dependency store>/run/pushes/<commit>` (one text line); deleting it makes the next approval push again

Facts:
- spec_inputs: requirements count, specification markdown length and estimate (empty -> null) per specification of the store's repository
- Source size counts tracked regular files without a NUL byte, as read from the working tree; map coverage counts tracked files per repo-map note state
- notify.ts renders every plan_failed note with a 'did not land' title and the note's text, not its card

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/architect.ts`](architect.ts.md)
- [`src/plan/brainstorm-graph.ts`](brainstorm-graph.ts.md)
- [`src/plan/brainstorm.ts`](brainstorm.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)

## Imported by

- [`src/actions/actions-brainstorm.ts`](../actions/actions-brainstorm.ts.md)
- [`src/pi/brainstorm-session.ts`](../pi/brainstorm-session.ts.md)
- [`src/plan/architect-runner.ts`](architect-runner.ts.md)
- [`src/plan/plan-landing.ts`](plan-landing.ts.md)
- [`src/plan/plan-stage.ts`](plan-stage.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`startApprovedPlan`](#interface-startApprovedPlan) | function | ×4 | ×4 | Starts the approved plan `planName` of `brainstormRepo`'s brainstorm: its plan stores, the waves its specifications may… | `src/plan/plan-approval.ts:410-434` |
| [`approvalPlanName`](#interface-approvalPlanName) | function | ×1 | ×1 | The plan name a written plan or specification item belongs to; undefined for any other record or a purge. | `src/plan/plan-approval.ts:465-468` |
| [`performUserCall`](#interface-performUserCall) | function | ×1 | ×1 | `brainstorm.call`: one op of the user's schema on `record`, then the approval of a written plan or specification. | `src/plan/plan-approval.ts:488-516` |
| [`requireSpecificationEditable`](#interface-requireSpecificationEditable) | function | ×1 | ×1 | Throws `refused` when the specification `id` has a wave that takes no new goal any more (reviewing, merging, merged). | `src/plan/plan-approval.ts:209-218` |

<a id="interface-startApprovedPlan"></a>

**`startApprovedPlan`** · `src/plan/plan-approval.ts:410-434` · function · ×4 files · ×4 uses

```ts
export async function startApprovedPlan(brainstormRepo: string, planName: string, context: { origin?: string; env?: RunnerEnv }): Promise<{ declared: string[]; updated: string[]; waiting: string[] }>
```

Starts the approved plan `planName` of `brainstormRepo`'s brainstorm: its plan stores, the waves its specifications
may have now, and their changed goals on the waves they have. Idempotent; `updated`: the tags of the waves whose goal
changed; `waiting`: the specifications still without a wave.

<a id="interface-approvalPlanName"></a>

**`approvalPlanName`** · `src/plan/plan-approval.ts:465-468` · function · ×1 files · ×1 uses

```ts
export function approvalPlanName(record: string, item: Item | null): string | undefined
```

The plan name a written plan or specification item belongs to; undefined for any other record or a purge.

<a id="interface-performUserCall"></a>

**`performUserCall`** · `src/plan/plan-approval.ts:488-516` · function · ×1 files · ×1 uses

```ts
export async function performUserCall(
  brainstorm: Brainstorm,
  record: BrainstormRecordName,
  call: UserBrainstormCall,
  context: { origin: string; env?: RunnerEnv },
): Promise<{ item: Item | null; started: Awaited<ReturnType<typeof startApprovedPlan>> | null }>
```

`brainstorm.call`: one op of the user's schema on `record`, then the approval of a written plan or specification.
- `brainstorm` writes as the calling session `context.origin`: an add belongs to it, an edit adopts a record without owner
- An edit or purge of a record of another brainstorm session is refused before the write, except parking, unparking or
  purging an idea (`isIdeaHousekeeping`): the owner clears ideas from any session, and the idea keeps its session
- An edit of a specification whose wave takes no new goal is refused before the write
- A plan that fails to start after the write keeps the item written; the error says so

<a id="interface-requireSpecificationEditable"></a>

**`requireSpecificationEditable`** · `src/plan/plan-approval.ts:209-218` · function · ×1 files · ×1 uses

```ts
export async function requireSpecificationEditable(brainstorm: Brainstorm, id: string): Promise<void>
```

Throws `refused` when the specification `id` has a wave that takes no new goal any more (reviewing, merging, merged).
