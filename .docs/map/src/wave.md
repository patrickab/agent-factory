# `src/wave`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                         | Description |
| ------------------------------------------------------------ | --- |
| [`contracts.ts`](wave/contracts.ts.md)                       | Wave contracts: memory-store facts tasks work by, their stamps, change diffs, apply and change reporting to waves. |
| [`gates-prove.ts`](wave/gates-prove.ts.md)                   | Gate proof: merge_gates run on a branch tip in a detached job so a target is known green before a wave declares on it. |
| [`orchestrator-session.ts`](wave/orchestrator-session.ts.md) | Reads a wave's orchestrator session for looks: turns, calls, usage, running turn subject, answered coder questions. |
| [`orchestrator.ts`](wave/orchestrator.ts.md)                 | A wave's orchestrator: one resumed session per wave (Pi or t3 thread) for orchestrating, questions, rulings, relays. |
| [`release-promotion.ts`](wave/release-promotion.ts.md)       | The factory's release against its repository's master (`release.status`) and a promotion started by an action… |
| [`review-each.ts`](wave/review-each.ts.md)                   | A wave's per-task review queue and fit pass: a resumed Pi session or a fresh thread per review; hands verdicts over. |
| [`review-preview.ts`](wave/review-preview.ts.md)             | The running preview around one task review (contracts review-preview, review-ui-checks): when the task's change touches… |
| [`role-figures.ts`](wave/role-figures.ts.md)                 | The role figures of a wave's table (contract agent-table) that come from the wave's records and git, one function per… |
| [`scout-caller.ts`](wave/scout-caller.ts.md)                 | Resolves who started a scout (wave, plan, task or session) from the pi-slot folder it runs in. |
| [`wave-build.ts`](wave/wave-build.ts.md)                     | Wave runner stages orchestrating and building: orchestrator turns, task starts, relays, questions, rulings. |
| [`wave-cancel.ts`](wave/wave-cancel.ts.md)                   | waves.cancel and the clean-up after a cancelled wave: scouts, tasks, conflict-branch undo, orphaned branch detach. |
| [`wave-declare.ts`](wave/wave-declare.ts.md)                 | waves.start and waves.add: declare a wave in full or not at all, and add/replace its tasks. |
| [`wave-fixes.ts`](wave/wave-fixes.ts.md)                     | Fix tasks the factory adds itself: a wave's conflict tasks (with markers commit) and the reviewer's `fix:` tasks. |
| [`wave-kept.ts`](wave/wave-kept.ts.md)                       | Builds and records the kept record of a final wave (runs, task facts and its table) as a `kept` event. |
| [`wave-message.ts`](wave/wave-message.ts.md)                 | waves.message: a supervisor message to a wave's orchestrator, one `message` event, poking a live wave. |
| [`wave-process.ts`](wave/wave-process.ts.md)                 | Process-wide state of the wave runner's steps: stop flag, command runner, stage-change append, held review slot. |
| [`wave-proof-gate.ts`](wave/wave-proof-gate.ts.md)           | A wave's proof gate: tasks start only after its base's gate proof passed; waves.retry proves the tip again. |
| [`wave-queue.ts`](wave/wave-queue.ts.md)                     | Queue of waves waiting on others (`after`): resolving names, the wait/stack look, starting a queued wave, pokes. |
| [`wave-record.ts`](wave/wave-record.ts.md)                   | Wave record: event union, WaveFold, the pure fold (`applyWaveEvent`), stage table and readers of events. |
| [`wave-remove.ts`](wave/wave-remove.ts.md)                   | waves.remove: deletes a wave's record, its tasks and, when nothing can be lost, its branch. |
| [`wave-retry.ts`](wave/wave-retry.ts.md)                     | Retries a blocked or interrupted wave (waves.retry), and retries a gates-blocked wave by itself on a green target tip. |
| [`wave-review.ts`](wave/wave-review.ts.md)                   | Wave runner stages reviewing and merging: rebase, suite gates, fit pass, conflicts, the one-commit landing. |
| [`wave-runner.ts`](wave/wave-runner.ts.md)                   | Detached process driving one wave to rest: lock, poke loop, stage dispatch; the runner's composition root. |
| [`wave-store.ts`](wave/wave-store.ts.md)                     | A wave's log, kept fold, per-repo index, markers, lock and poke; the one place waves are read and appended. |
| [`wave-table.ts`](wave/wave-table.ts.md)                     | A wave's table (contract agent-table): one row per agent of its look with its session figures, wall time, cost and its… |
| [`wave-task-start.ts`](wave/wave-task-start.ts.md)           | The wave runner's scheduler: launches every startable pending task and records its `task` event. |
| [`wave-task-steps.ts`](wave/wave-task-steps.ts.md)           | Checked steps of a task that touch its wave: lookup, lock, start, retry, cancel, remove, message. |
| [`wave-tasks.ts`](wave/wave-tasks.ts.md)                     | Pure task scheduling of a wave (what may start, is stranded, unreachable or stuck) and task-spec validation. |
| [`wave-test-kit.ts`](wave/wave-test-kit.ts.md)               | Shared test kit of wave tests: real git repos, waves with task records and sessions, fake pi, session writers. |
| [`wave-update.ts`](wave/wave-update.ts.md)                   | tasks.update, waves.update, a coder's handover and the runner's `launchSpec` claim. |
| [`wave-views.ts`](wave/wave-views.ts.md)                     | The wave as clients see it: lookWave, task views, agent rows, rest/attention checks and allowed actions. |
| [`wave-wait.ts`](wave/wave-wait.ts.md)                       | tasks.wait: polls watched tasks, waves, proofs and workspaces until all rest, one needs attention, or time runs out. |

## Imports from

- [`src/`](../src.md)
- [`src/actions/`](actions.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/pi/`](pi.md)
- [`src/plan/`](plan.md)
- [`src/pool/`](pool.md)
- [`src/stats/`](stats.md)
- [`src/task/`](task.md)

## Imported by

- [`scripts/`](../scripts.md)
- [`src/`](../src.md)
- [`src/actions/`](actions.md)
- [`src/notify/`](notify.md)
- [`src/pi/`](pi.md)
- [`src/plan/`](plan.md)
- [`src/scenarios/`](scenarios.md)
- [`src/stats/`](stats.md)
- [`src/task/`](task.md)
- [`src/views/`](views.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`listWaves`](wave/wave-store.ts.md#interface-listWaves) | function | ×14 | ×18 | The waves `filter` chooses (`WaveFilter`), oldest first; waves declared in the same millisecond by id (stable, not… | `src/wave/wave-store.ts:280-290` |
| [`WaveFile`](wave/wave-record.ts.md#interface-WaveFile) | interface | ×13 | ×30 |  | `src/wave/wave-record.ts:203-207` |
| [`waveFinal`](wave/wave-record.ts.md#interface-waveFinal) | constant | ×11 | ×20 |  | `src/wave/wave-record.ts:67` |
| [`planNameOf`](wave/wave-store.ts.md#interface-planNameOf) | function | ×10 | ×18 | The plan name of a store `&lt;repo dir>/&lt;plan name>`. | `src/wave/wave-store.ts:313-315` |
| [`lookWave`](wave/wave-views.ts.md#interface-lookWave) | function | ×8 | ×10 | The wave `id` as clients see it: its fold, its tasks' states and usage, whether its runner lives, its agents and runs.… | `src/wave/wave-views.ts:156-216` |
| [`findWave`](wave/wave-store.ts.md#interface-findWave) | function | ×7 | ×11 | The wave `name` names: its id or a unique prefix of it, else its tag (the newest wave carrying it that is not… | `src/wave/wave-store.ts:462-471` |
| [`WaveFold`](wave/wave-record.ts.md#interface-WaveFold) | interface | ×5 | ×26 | Everything of a `WaveView` that needs no task state, and the last stage event's `detail`. | `src/wave/wave-record.ts:234-276` |
| [`WaveEvent`](wave/wave-record.ts.md#interface-WaveEvent) | type | ×4 | ×10 | One line after the declaration. | `src/wave/wave-record.ts:107-167` |
| [`WaveLook`](wave/wave-views.ts.md#interface-WaveLook) | type | ×4 | ×5 | A wave's view and the log it was folded from (a notice keys on it), its agents, when it left the queue and when it… | `src/wave/wave-views.ts:120` |
| [`declareWave`](wave/wave-declare.ts.md#interface-declareWave) | function | ×4 | ×4 | Declares a wave (`waves.start`) and pokes its runner; answers its view. | `src/wave/wave-declare.ts:118-198` |
| [`noteToSupervisor`](wave/wave-store.ts.md#interface-noteToSupervisor) | function | ×4 | ×10 | The reviewer's `notify_supervisor`: one `note` event, which `notify.ts` turns into one notice to the wave's origin. | `src/wave/wave-store.ts:479-481` |
| [`readWave`](wave/wave-store.ts.md#interface-readWave) | function | ×4 | ×5 | The wave's file. A missing wave is a `not_found` `FactoryError`; a log without its declaration an `Error` naming it. | `src/wave/wave-store.ts:269-274` |
| [`CONTRACT_DIR`](wave/contracts.ts.md#interface-CONTRACT_DIR) | constant | ×3 | ×3 |  | `src/wave/contracts.ts:32` |
| [`EndedFold`](wave/wave-record.ts.md#interface-EndedFold) | type | ×3 | ×8 | An ended wave's fold with its kept record. | `src/wave/wave-record.ts:279` |
| [`ORCHESTRATOR_WAVE_ENV`](wave/orchestrator.ts.md#interface-ORCHESTRATOR_WAVE_ENV) | constant | ×3 | ×4 |  | `src/wave/orchestrator.ts:67` |
| [`ProofView`](wave/gates-prove.ts.md#interface-ProofView) | interface | ×3 | ×5 |  | `src/wave/gates-prove.ts:54-64` |
| [`taskView`](wave/wave-views.ts.md#interface-taskView) | function | ×3 | ×8 |  | `src/wave/wave-views.ts:42-44` |
| [`waveTaskViews`](wave/wave-views.ts.md#interface-waveTaskViews) | function | ×3 | ×3 | The looks of the wave's started tasks by key (`taskLook`), with their views and wall time by state as maps of their… | `src/wave/wave-views.ts:57-81` |
| [`ContractChange`](wave/contracts.ts.md#interface-ContractChange) | type | ×2 | ×3 | One changed part of a contract: a whole fact or document, or the lines of it that differ. | `src/wave/contracts.ts:178-187` |
| [`ListingReads`](wave/wave-views.ts.md#interface-ListingReads) | type | ×2 | ×2 | What a listing reads once for all its waves: every task record by id. | `src/wave/wave-views.ts:50` |
| [`MessageSender`](wave/wave-task-steps.ts.md#interface-MessageSender) | type | ×2 | ×2 | Who sent a task a message: the orchestrator through its `factory` tool, the supervisor through any other call. | `src/wave/wave-task-steps.ts:197` |
| [`ORCHESTRATOR_PLAN_ENV`](wave/orchestrator.ts.md#interface-ORCHESTRATOR_PLAN_ENV) | constant | ×2 | ×3 |  | `src/wave/orchestrator.ts:66` |
| [`ORCHESTRATOR_QUESTION_TASK_ENV`](wave/orchestrator.ts.md#interface-ORCHESTRATOR_QUESTION_TASK_ENV) | constant | ×2 | ×2 | The task whose coder's question the orchestrator's turn answers: its `ask_supervisor` passes that question on. | `src/wave/orchestrator.ts:69` |
| [`ORCHESTRATOR_WORKTREE_ENV`](wave/orchestrator.ts.md#interface-ORCHESTRATOR_WORKTREE_ENV) | constant | ×2 | ×2 |  | `src/wave/orchestrator.ts:70` |
| [`OrchestrationClosing`](wave/orchestrator.ts.md#interface-OrchestrationClosing) | type | ×2 | ×3 | The orchestrator's closing of a wave, restated in full by every `orchestration_done`. | `src/wave/orchestrator.ts:79-87` |
| [`OwnerNoteSection`](wave/wave-record.ts.md#interface-OwnerNoteSection) | type | ×2 | ×4 | The owner-notes section an orchestrator's entry marked `owner` goes to: owner_changes, deviations, limits, follow_ups… | `src/wave/wave-record.ts:102` |
| [`WaveTaskReview`](wave/wave-record.ts.md#interface-WaveTaskReview) | type | ×2 | ×2 | One review of a task of a wave (`review-each.ts`): `key`/`taskId` the task, `round` the task's round judged, `tree` the… | `src/wave/wave-record.ts:93` |
| [`baseProof`](wave/gates-prove.ts.md#interface-baseProof) | function | ×2 | ×2 | The proof the tasks of a wave on `commit` wait for, null when the tip is known green without one: it has no… | `src/wave/gates-prove.ts:200-209` |
| [`byStarted`](wave/wave-views.ts.md#interface-byStarted) | function | ×2 | ×2 |  | `src/wave/wave-views.ts:148-150` |
| [`commitSubjects`](wave/wave-fixes.ts.md#interface-commitSubjects) | function | ×2 | ×3 | The subjects of `base..tip`'s commits on `files` as bullets, at most `SUBJECTS_SHOWN`. | `src/wave/wave-fixes.ts:106-111` |
| [`computeWaveTable`](wave/wave-table.ts.md#interface-computeWaveTable) | function | ×2 | ×2 | The table of the wave as `look` shows it, computed now. | `src/wave/wave-table.ts:52-81` |
| [`findTask`](wave/wave-task-steps.ts.md#interface-findTask) | function | ×2 | ×6 | The task whose id is `id` or starts with it; a wave's pending task is refused. | `src/wave/wave-task-steps.ts:51-55` |
| [`findTaskOrPending`](wave/wave-task-steps.ts.md#interface-findTaskOrPending) | function | ×2 | ×3 | The task whose id is `id` or starts with it: its record, else the first such pending task of the waves. | `src/wave/wave-task-steps.ts:34-46` |
| [`handOver`](wave/wave-update.ts.md#interface-handOver) | function | ×2 | ×2 | A coder's handover (`factory_note`) from its task `fromTaskId` to the task `key` of the same wave: appended to its… | `src/wave/wave-update.ts:255-280` |
| [`isPending`](wave/wave-task-steps.ts.md#interface-isPending) | constant | ×2 | ×3 |  | `src/wave/wave-task-steps.ts:48` |
| [`isWavesAddCall`](wave/orchestrator-session.ts.md#interface-isWavesAddCall) | constant | ×2 | ×2 | An orchestrator's `factory` call adding tasks to its wave (`waves.add`). | `src/wave/orchestrator-session.ts:24` |
| [`pokeWave`](wave/wave-store.ts.md#interface-pokeWave) | function | ×2 | ×2 | Makes the wave's runner look at the wave: the marker, then a new runner with `env` (default `process.env`) unless a… | `src/wave/wave-store.ts:101-114` |
| [`proofView`](wave/gates-prove.ts.md#interface-proofView) | function | ×2 | ×2 |  | `src/wave/gates-prove.ts:112-114` |
| [`redProof`](wave/gates-prove.ts.md#interface-redProof) | function | ×2 | ×2 | The latest failing proof of `commit` in `repo` while no proof of it passed or runs (`baseProof` would start one). | `src/wave/gates-prove.ts:227-231` |
| [`scoutAgentRow`](wave/wave-views.ts.md#interface-scoutAgentRow) | function | ×2 | ×3 |  | `src/wave/wave-views.ts:291-297` |
| [`stopWaveRunners`](wave/wave-store.ts.md#interface-stopWaveRunners) | function | ×2 | ×2 | Ends the wave's runners (SIGTERM: the runner cancels its commands and lets the lock go). | `src/wave/wave-store.ts:132-134` |
| [`storeDependencies`](wave/wave-store.ts.md#interface-storeDependencies) | function | ×2 | ×2 | The plan store's dependencies: those of its most recently declared wave that has any; [] when none has. | `src/wave/wave-store.ts:324-328` |
| [`taskWave`](wave/wave-views.ts.md#interface-taskWave) | function | ×2 | ×2 | What the task's view reads of its wave (`TaskWave`): null outside one, `removed` when its wave is gone. `known`: the… | `src/wave/wave-views.ts:30-40` |
| [`updateWave`](wave/wave-update.ts.md#interface-updateWave) | function | ×2 | ×2 | `waves.update`: title, request, goal and `after` checked and appended under the log lock as one `update` event. | `src/wave/wave-update.ts:193-236` |
| [`waveContractName`](wave/contracts.ts.md#interface-waveContractName) | function | ×2 | ×2 | The contract of the wave's own decisions and file ownership: `wave-` + its tag in the contract alphabet. | `src/wave/contracts.ts:491-493` |
| [`wavePath`](wave/wave-store.ts.md#interface-wavePath) | function | ×2 | ×5 |  | `src/wave/wave-store.ts:63-65` |
| [`wavesDir`](wave/wave-store.ts.md#interface-wavesDir) | function | ×2 | ×2 |  | `src/wave/wave-store.ts:47-49` |
| [`writeWaveContract`](wave/contracts.ts.md#interface-writeWaveContract) | function | ×2 | ×2 | The orchestrator's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; the wave lists it… | `src/wave/contracts.ts:496-501` |
| [`FactoryToolCall`](wave/wave-process.ts.md#interface-FactoryToolCall) | type | ×1 | ×2 | The `factory` tool (`callFactoryTool`) called as the supervisor, or as the wave's orchestrator on its own `wave`: the… | `src/wave/wave-process.ts:49` |
| [`FoldedTask`](wave/wave-record.ts.md#interface-FoldedTask) | type | ×1 | ×1 | A wave's task as the log knows it: `started` and `sessionId` set by the `task` event that started it. `dropped`: never… | `src/wave/wave-record.ts:213-231` |
| [`ORCHESTRATION_DONE_TOOL`](wave/orchestrator.ts.md#interface-ORCHESTRATION_DONE_TOOL) | constant | ×1 | ×6 |  | `src/wave/orchestrator.ts:65` |
| [`OwnerNote`](wave/wave-record.ts.md#interface-OwnerNote) | type | ×1 | ×1 | An entry of a wave's closing that the owner sees, uses or must decide. | `src/wave/wave-record.ts:104` |
| [`Promotion`](wave/release-promotion.ts.md#interface-Promotion) | interface | ×1 | ×2 |  | `src/wave/release-promotion.ts:31-44` |
| [`RECENT_WAVES_MS`](wave/wave-store.ts.md#interface-RECENT_WAVES_MS) | constant | ×1 | ×1 | How long a final wave, from its last write, stays in the default listing and in its repository's index. | `src/wave/wave-store.ts:144` |
| [`ReleaseStatus`](wave/release-promotion.ts.md#interface-ReleaseStatus) | interface | ×1 | ×2 |  | `src/wave/release-promotion.ts:46-62` |
| [`RunPlace`](wave/wave-views.ts.md#interface-RunPlace) | type | ×1 | ×2 | Where a run belongs (contract wave-metrics-specification-39/runs). | `src/wave/wave-views.ts:141` |
| [`WatchedWorkspaces`](wave/wave-wait.ts.md#interface-WatchedWorkspaces) | type | ×1 | ×1 | The workspaces (exact ids) a `tasks.wait` watches, and the reader of their current view. | `src/wave/wave-wait.ts:27` |
| [`WaveDecision`](wave/contracts.ts.md#interface-WaveDecision) | type | ×1 | ×3 | One decision of a wave's contract fact `decisions`, with the reason a later reader needs not to undo it. | `src/wave/contracts.ts:41` |
| [`WaveOrchestrator`](wave/orchestrator-session.ts.md#interface-WaveOrchestrator) | type | ×1 | ×1 | A wave's orchestrator session as read once per look: its turns, its summary, its running turn's subject, the questions… | `src/wave/orchestrator-session.ts:55` |
| [`WavePlanSteps`](wave/wave-declare.ts.md#interface-WavePlanSteps) | type | ×1 | ×1 | The plan steps of declaring or updating a plan's wave (`WAVE_PLAN_STEPS` in `plan-store.ts`), run where its checks… | `src/wave/wave-declare.ts:108-115` |
| [`addWaveTasks`](wave/wave-declare.ts.md#interface-addWaveTasks) | function | ×1 | ×1 | Adds `tasks` (`waves.add`'s, unchecked specs) to the wave `waveId` names and pokes its runner; answers its view. | `src/wave/wave-declare.ts:201-243` |
| [`agentRow`](wave/wave-views.ts.md#interface-agentRow) | function | ×1 | ×1 | The one row builder of every agent, its run (`AgentRun`, contract `metrics`) included: `handle` (`&lt;type>:&lt;id>`, the… | `src/wave/wave-views.ts:131-135` |
| [`appendWaveEvents`](wave/wave-store.ts.md#interface-appendWaveEvents) | function | ×1 | ×1 | Appends events to an existing wave in one write under its log's lock. `events` may be a function of the wave's fold… | `src/wave/wave-store.ts:231-246` |
| [`appendWaveSync`](wave/wave-store.ts.md#interface-appendWaveSync) | function | ×1 | ×1 |  | `src/wave/wave-store.ts:259-261` |
| [`applyContract`](wave/contracts.ts.md#interface-applyContract) | function | ×1 | ×1 | `contracts.apply`: one memory-store op on one fact of the contract `name` of the store `plan`, under the contracts… | `src/wave/contracts.ts:451-468` |
| [`awaitsRuling`](wave/wave-record.ts.md#interface-awaitsRuling) | function | ×1 | ×1 | Whether the orchestrator of an orchestrated wave rules on the block of task `key` (null: the rejection) since `since`. | `src/wave/wave-record.ts:173-176` |
| [`awaitsWaveRuling`](wave/wave-record.ts.md#interface-awaitsWaveRuling) | function | ×1 | ×1 | Whether an orchestrated wave still awaits its orchestrator's ruling on the wave: its rejection, or its own suites… | `src/wave/wave-record.ts:184-192` |
| [`cancelCheckedTask`](wave/wave-task-steps.ts.md#interface-cancelCheckedTask) | function | ×1 | ×1 | `tasks.cancel` of a started task: its refusal, else cancelled. | `src/wave/wave-task-steps.ts:260-263` |
| [`cancelPendingWaveTask`](wave/wave-task-steps.ts.md#interface-cancelPendingWaveTask) | function | ×1 | ×1 | Drops a wave's pending task in one compare-and-append: a `tasks` event with it `dropped`, and an `update` per task… | `src/wave/wave-task-steps.ts:69-86` |
| [`cancelWave`](wave/wave-cancel.ts.md#interface-cancelWave) | function | ×1 | ×1 |  | `src/wave/wave-cancel.ts:25-42` |
| [`coderRow`](wave/wave-views.ts.md#interface-coderRow) | function | ×1 | ×1 | A started task's agent (coder or documenter), named by its key: its own usage and its time in state `running`. | `src/wave/wave-views.ts:285-289` |
| [`contractCheck`](wave/contracts.ts.md#interface-contractCheck) | function | ×1 | ×1 | The task runner's look before a coder turn of the task in session `sessionId`: the follow-ups left on its record and… | `src/wave/contracts.ts:341-372` |
| [`contractKind`](wave/contracts.ts.md#interface-contractKind) | function | ×1 | ×1 | Whether the contract `name` is a directory of facts, one document, or does not exist (null). | `src/wave/contracts.ts:72-75` |
| [`contractsByStability`](wave/contracts.ts.md#interface-contractsByStability) | function | ×1 | ×1 | The plan's contracts by name, then the wave contracts by name: a wave's own contract changes during the wave, and name… | `src/wave/contracts.ts:134-140` |
| [`decisionsFactText`](wave/contracts.ts.md#interface-decisionsFactText) | function | ×1 | ×1 | The text of a wave contract's `decisions` fact: `- &lt;decision>` then `  Why: &lt;reason>` per entry. | `src/wave/contracts.ts:47-51` |
| [`decisionsOfFact`](wave/contracts.ts.md#interface-decisionsOfFact) | function | ×1 | ×1 | The decision texts of a `decisions` fact written by `decisionsFactText`, without their reasons. | `src/wave/contracts.ts:54-57` |
| [`failingProof`](wave/gates-prove.ts.md#interface-failingProof) | function | ×1 | ×1 | The latest failing proof of `commit` in `repo`, if one ended. | `src/wave/gates-prove.ts:222-224` |
| [`isAnsweredAt`](wave/wave-record.ts.md#interface-isAnsweredAt) | constant | ×1 | ×1 | Whether a `message` event follows the event at `index`. | `src/wave/wave-record.ts:470` |
| [`isRoundsBlock`](wave/wave-record.ts.md#interface-isRoundsBlock) | function | ×1 | ×1 | A wave task's block its orchestrator rules on: its rounds used up (`max_rounds: &lt;gates or review>`) or stopped at the… | `src/wave/wave-record.ts:195-197` |
| [`isWaveId`](wave/wave-store.ts.md#interface-isWaveId) | function | ×1 | ×1 |  | `src/wave/wave-store.ts:43-45` |
| [`keptOf`](wave/wave-kept.ts.md#interface-keptOf) | function | ×1 | ×1 | The kept record of a final wave from its look: its runs and its tasks' facts, exactly what the look computed, and its… | `src/wave/wave-kept.ts:17-22` |
| [`liveWaveRunners`](wave/wave-store.ts.md#interface-liveWaveRunners) | function | ×1 | ×1 | The wave's live runner: the holder of its lock (`lockRunner`), named by the wave id; as a list. | `src/wave/wave-store.ts:126-129` |
| [`messageOrchestrator`](wave/wave-message.ts.md#interface-messageOrchestrator) | function | ×1 | ×1 |  | `src/wave/wave-message.ts:25-43` |
| [`messageTask`](wave/wave-task-steps.ts.md#interface-messageTask) | function | ×1 | ×1 | `tasks.message`: the checks, then the text delivered (a resting task: through a new runner that takes the task lock; a… | `src/wave/wave-task-steps.ts:205-210` |
| [`milestoneEnded`](wave/wave-record.ts.md#interface-milestoneEnded) | function | ×1 | ×1 | Whether a milestone with its waves at `stages` has ended: every one final and one merged (a milestone with nothing… | `src/wave/wave-record.ts:79-81` |
| [`namedTaskId`](wave/wave-task-steps.ts.md#interface-namedTaskId) | function | ×1 | ×6 | The id of the task `name` names, exactly one way; a name its wave lacks is `not_found`. | `src/wave/wave-task-steps.ts:104-110` |
| [`onlyAdds`](wave/contracts.ts.md#interface-onlyAdds) | function | ×1 | ×1 | Whether every change only adds text (a change whose old text is not known is no addition). | `src/wave/contracts.ts:271-273` |
| [`openOrchestratorQuestionIndex`](wave/wave-record.ts.md#interface-openOrchestratorQuestionIndex) | function | ×1 | ×1 | The index of the orchestrator's last own question that no `message` event follows; -1 when none. | `src/wave/wave-record.ts:473-476` |
| [`orchestratorHome`](wave/orchestrator.ts.md#interface-orchestratorHome) | function | ×1 | ×1 | The session directory (brief, turn lock) and the session id of the orchestrator of wave `waveId`, beside the wave's… | `src/wave/orchestrator.ts:74-76` |
| [`orchestratorTurnAt`](wave/wave-record.ts.md#interface-orchestratorTurnAt) | function | ×1 | ×1 | The turn recorded by the wave's latest orchestrator launch at or before `at`; null: none, or one launched without a… | `src/wave/wave-record.ts:445-449` |
| [`proofsDir`](wave/gates-prove.ts.md#interface-proofsDir) | function | ×1 | ×1 |  | `src/wave/gates-prove.ts:68-70` |
| [`proofsOf`](wave/gates-prove.ts.md#interface-proofsOf) | function | ×1 | ×1 | The views of the proofs Pi session `origin` declared. | `src/wave/gates-prove.ts:152-154` |
| [`proveBranch`](wave/gates-prove.ts.md#interface-proveBranch) | function | ×1 | ×1 | `gates.prove`: a proof of `branch`'s tip in `repo` started; answers its view. | `src/wave/gates-prove.ts:189-193` |
| [`queueMessage`](wave/wave-task-steps.ts.md#interface-queueMessage) | function | ×1 | ×1 | `tasks.message` to a wave's pending task: an `update` event holding the message with its sender line, which… | `src/wave/wave-task-steps.ts:225-240` |
| [`readContract`](wave/contracts.ts.md#interface-readContract) | function | ×1 | ×1 | The facts of the contract `name` (path -> text); an empty map when it does not exist, an error when it cannot be read. | `src/wave/contracts.ts:98-119` |
| [`readWaveFolds`](wave/wave-store.ts.md#interface-readWaveFolds) | function | ×1 | ×1 | The kept fold of every wave linked from `wavesDir()`: one read of its kept fold each while current. A dangling link is… | `src/wave/wave-store.ts:354-360` |
| [`readWaveSyncs`](wave/wave-store.ts.md#interface-readWaveSyncs) | function | ×1 | ×1 | Oldest first; [] when none. | `src/wave/wave-store.ts:264-266` |
| [`releaseStatus`](wave/release-promotion.ts.md#interface-releaseStatus) | function | ×1 | ×1 | The current release against master's head of the factory's repository `repo`. | `src/wave/release-promotion.ts:119-143` |
| [`removeTask`](wave/wave-task-steps.ts.md#interface-removeTask) | function | ×1 | ×1 | `tasks.remove`: its branch and record deleted under the task lock; `dropped` what `force` dropped, or null. | `src/wave/wave-task-steps.ts:266-276` |
| [`removeWaveWithTasks`](wave/wave-remove.ts.md#interface-removeWaveWithTasks) | function | ×1 | ×1 |  | `src/wave/wave-remove.ts:25-82` |
| [`retryTask`](wave/wave-task-steps.ts.md#interface-retryTask) | function | ×1 | ×1 | `tasks.retry`: the checked retry, then `message` sent as `tasks.message` sends it, else its wave poked. | `src/wave/wave-task-steps.ts:253-257` |
| [`retryWave`](wave/wave-retry.ts.md#interface-retryWave) | function | ×1 | ×1 |  | `src/wave/wave-retry.ts:41-86` |
| [`scoutCallerOf`](wave/scout-caller.ts.md#interface-scoutCallerOf) | function | ×1 | ×1 | The caller of a scout started in `dir` (a real path), the store of its plan and the overrides of the wave whose models… | `src/wave/scout-caller.ts:30-41` |
| [`sessionPart`](wave/wave-views.ts.md#interface-sessionPart) | constant | ×1 | ×1 | What a row takes from a session file it has: its own calls, a session without a call has zero usage. | `src/wave/wave-views.ts:138` |
| [`startLoneTask`](wave/wave-task-steps.ts.md#interface-startLoneTask) | function | ×1 | ×1 | `tasks.start`: a task outside a wave launched on the branch checked out in `cwd`, once its models are available;… | `src/wave/wave-task-steps.ts:282-292` |
| [`startPromotion`](wave/release-promotion.ts.md#interface-startPromotion) | function | ×1 | ×1 | `release.promote`: starts the promotion of master's head of `repo`; answers it running. | `src/wave/release-promotion.ts:155-168` |
| [`tagPrefix`](wave/wave-record.ts.md#interface-tagPrefix) | function | ×1 | ×1 | A milestone's tag prefix: the tag up to and including its last `/`; a one-segment tag: "". | `src/wave/wave-record.ts:74-76` |
| [`turnsTime`](wave/orchestrator-session.ts.md#interface-turnsTime) | function | ×1 | ×1 |  | `src/wave/orchestrator-session.ts:75-77` |
| [`untoldContractChanges`](wave/wave-record.ts.md#interface-untoldContractChanges) | function | ×1 | ×1 | The contract changes no turn of the wave's orchestrator was told yet; never its own writes. | `src/wave/wave-record.ts:487-493` |
| [`untoldMessages`](wave/wave-record.ts.md#interface-untoldMessages) | function | ×1 | ×1 | The supervisor's messages no turn of the orchestrator was told yet, each with the orchestrator's question it answers… | `src/wave/wave-record.ts:452-464` |
| [`updateTask`](wave/wave-update.ts.md#interface-updateTask) | function | ×1 | ×1 | `tasks.update`: a pending task's change appended as one `update` event, a started task's body sent to its coder and… | `src/wave/wave-update.ts:72-132` |
| [`waitForTasks`](wave/wave-wait.ts.md#interface-waitForTasks) | function | ×1 | ×1 | Polls the watched tasks and waves until all rest, one needs attention, the deadline passes or nothing is watched. A… | `src/wave/wave-wait.ts:41-74` |
| [`watchedIds`](wave/wave-wait.ts.md#interface-watchedIds) | function | ×1 | ×1 | The tasks and gate proofs `ids` name (an id no task has may be a proof's). | `src/wave/wave-wait.ts:77-89` |
| [`watchedNothing`](wave/wave-wait.ts.md#interface-watchedNothing) | constant | ×1 | ×1 | What a wait of workspaces alone watches. | `src/wave/wave-wait.ts:33` |
| [`watchedTag`](wave/wave-wait.ts.md#interface-watchedTag) | function | ×1 | ×1 | The tasks and waves under `tag`. | `src/wave/wave-wait.ts:97-99` |
| [`watchedWave`](wave/wave-wait.ts.md#interface-watchedWave) | function | ×1 | ×1 | The wave `waveId` and its tasks. | `src/wave/wave-wait.ts:92-94` |
| [`waveClosed`](wave/wave-record.ts.md#interface-waveClosed) | constant | ×1 | ×1 |  | `src/wave/wave-record.ts:69` |
| [`waveDir`](wave/wave-store.ts.md#interface-waveDir) | function | ×1 | ×2 | The wave's entry in `wavesDir()`: a link to its home. | `src/wave/wave-store.ts:59-61` |
| [`waveNeedsAttention`](wave/wave-views.ts.md#interface-waveNeedsAttention) | function | ×1 | ×1 | It waits for the supervisor (invariant 8): resting `blocked` or interrupted, or stuck (building, whether or not its… | `src/wave/wave-views.ts:109-111` |
| [`waveSlotDependencies`](wave/wave-store.ts.md#interface-waveSlotDependencies) | function | ×1 | ×1 | The `.deps` links of a wave's pi-slots: its declaration's dependencies as shared checkouts of its plan; undefined… | `src/wave/wave-store.ts:318-321` |
| [`waveTable`](wave/wave-table.ts.md#interface-waveTable) | function | ×1 | ×1 | The wave `waveId`'s table: its kept one once final, else computed now. | `src/wave/wave-table.ts:35-38` |
| [`waveTasksMerged`](wave/wave-record.ts.md#interface-waveTasksMerged) | constant | ×1 | ×1 | A wave whose tasks are all merged into its branch: a wave after it may start on its change (`afterLook`). | `src/wave/wave-record.ts:71` |
| [`withContractsLock`](wave/contracts.ts.md#interface-withContractsLock) | function | ×1 | ×1 | Runs `act` holding the contracts lock (waits for another holder up to `LOCK_WAIT_MS`). | `src/wave/contracts.ts:276-278` |
| [`writePlanContract`](wave/contracts.ts.md#interface-writePlanContract) | function | ×1 | ×1 | The architect's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; no wave lists it. | `src/wave/contracts.ts:504-506` |

**`listWaves`** · `src/wave/wave-store.ts:280-290` · function · ×14 files · ×18 uses

```ts
export async function listWaves(filter: WaveFilter = {}): Promise<WaveFile[]>
```

The waves `filter` chooses (`WaveFilter`), oldest first; waves declared in the same millisecond by id (stable, not
their declaration order), never in the varying order the directories are read in. A wave whose link dangles is left out.

**`WaveFile`** · `src/wave/wave-record.ts:203-207` · interface · ×13 files · ×30 uses

```ts
export interface WaveFile
```

**`waveFinal`** · `src/wave/wave-record.ts:67` · constant · ×11 files · ×20 uses

```ts
export const waveFinal
```

**`planNameOf`** · `src/wave/wave-store.ts:313-315` · function · ×10 files · ×18 uses

```ts
export function planNameOf(store: string): string
```

The plan name of a store `<repo dir>/<plan name>`.

**`lookWave`** · `src/wave/wave-views.ts:156-216` · function · ×8 files · ×10 uses

```ts
export async function lookWave(id: string, all?: readonly WaveFile[], read: ListingReads = {}): Promise<WaveLook>
```

The wave `id` as clients see it: its fold, its tasks' states and usage, whether its runner lives, its agents and
runs. `all`: every wave, read already (else they are read); `read`: a listing's shared reads.

**`findWave`** · `src/wave/wave-store.ts:462-471` · function · ×7 files · ×11 uses

```ts
export async function findWave(name: string): Promise<WaveFile>
```

The wave `name` names: its id or a unique prefix of it, else its tag (the newest wave carrying it that is not
cancelled, as `after` resolves one). An id prefix wins over a tag: only a name no id starts with reads every wave.

**`WaveFold`** · `src/wave/wave-record.ts:234-276` · interface · ×5 files · ×26 uses

```ts
export interface WaveFold extends WaveDeclaration
```

Everything of a `WaveView` that needs no task state, and the last stage event's `detail`.

**`WaveEvent`** · `src/wave/wave-record.ts:107-167` · type · ×4 files · ×10 uses

```ts
export type WaveEvent
```

One line after the declaration.

**`WaveLook`** · `src/wave/wave-views.ts:120` · type · ×4 files · ×5 uses

```ts
export type WaveLook
```

A wave's view and the log it was folded from (a notice keys on it), its agents, when it left the queue and when it
reached its final stage. `orchestrator`: its session read once for the look, null before its first turn. `runs`: its
agents' runs and the unknown runs of tasks whose record is gone; `unknown`: the runs of unknown usage. `taskLooks`:
its started tasks' looks by key. `lastFacts`: the time of the last fact its records hold of each agent's run, by
handle (`waveLastFacts`); an agent without one is absent.

**`declareWave`** · `src/wave/wave-declare.ts:118-198` · function · ×4 files · ×4 uses

```ts
export async function declareWave(params: WaveInput, { cwd, env, origin }: DeclareContext, planSteps: WavePlanSteps)
```

Declares a wave (`waves.start`) and pokes its runner; answers its view.

**`noteToSupervisor`** · `src/wave/wave-store.ts:479-481` · function · ×4 files · ×10 uses

```ts
export async function noteToSupervisor(waveId: string, text: string, taskId: string | null, by?: "orchestrator" | "plan" | "plan_failed" | "retry", card?: FactoryCard, ask?: DecisionAsk): Promise<void>
```

The reviewer's `notify_supervisor`: one `note` event, which `notify.ts` turns into one notice to the wave's origin.

**`readWave`** · `src/wave/wave-store.ts:269-274` · function · ×4 files · ×5 uses

```ts
export async function readWave(id: string): Promise<WaveFile>
```

The wave's file. A missing wave is a `not_found` `FactoryError`; a log without its declaration an `Error` naming it.

**`CONTRACT_DIR`** · `src/wave/contracts.ts:32` · constant · ×3 files · ×3 uses

```ts
export const CONTRACT_DIR
```

**`EndedFold`** · `src/wave/wave-record.ts:279` · type · ×3 files · ×8 uses

```ts
export type EndedFold
```

An ended wave's fold with its kept record.

**`ORCHESTRATOR_WAVE_ENV`** · `src/wave/orchestrator.ts:67` · constant · ×3 files · ×4 uses

```ts
export const ORCHESTRATOR_WAVE_ENV
```

**`ProofView`** · `src/wave/gates-prove.ts:54-64` · interface · ×3 files · ×5 uses

```ts
export interface ProofView extends ProofDeclaration
```

**`taskView`** · `src/wave/wave-views.ts:42-44` · function · ×3 files · ×8 uses

```ts
export async function taskView(record: TaskRecord): Promise<TaskView>
```

**`waveTaskViews`** · `src/wave/wave-views.ts:57-81` · function · ×3 files · ×3 uses

```ts
export async function waveTaskViews(
  fold: WaveFold,
  read: ListingReads = {},
): Promise<{ states: TaskStates; looks: Map<string, TaskLook>; views: Map<string, TaskView>; spents: Map<string, Spent<State | "gates">["ms"]>; missing: WaveFold["tasks"] }>
```

The looks of the wave's started tasks by key (`taskLook`), with their views and wall time by state as maps of their
own. A started task whose record is gone (removed) counts as `cancelled`, it never finishes, and is listed in
`missing`: its agent's usage is unknown.

**`ContractChange`** · `src/wave/contracts.ts:178-187` · type · ×2 files · ×3 uses

```ts
export type ContractChange
```

One changed part of a contract: a whole fact or document, or the lines of it that differ.

**`ListingReads`** · `src/wave/wave-views.ts:50` · type · ×2 files · ×2 uses

```ts
export type ListingReads
```

What a listing reads once for all its waves: every task record by id.

**`MessageSender`** · `src/wave/wave-task-steps.ts:197` · type · ×2 files · ×2 uses

```ts
export type MessageSender
```

Who sent a task a message: the orchestrator through its `factory` tool, the supervisor through any other call.

**`ORCHESTRATOR_PLAN_ENV`** · `src/wave/orchestrator.ts:66` · constant · ×2 files · ×3 uses

```ts
export const ORCHESTRATOR_PLAN_ENV
```

**`ORCHESTRATOR_QUESTION_TASK_ENV`** · `src/wave/orchestrator.ts:69` · constant · ×2 files · ×2 uses

```ts
export const ORCHESTRATOR_QUESTION_TASK_ENV
```

The task whose coder's question the orchestrator's turn answers: its `ask_supervisor` passes that question on.

**`ORCHESTRATOR_WORKTREE_ENV`** · `src/wave/orchestrator.ts:70` · constant · ×2 files · ×2 uses

```ts
export const ORCHESTRATOR_WORKTREE_ENV
```

**`OrchestrationClosing`** · `src/wave/orchestrator.ts:79-87` · type · ×2 files · ×3 uses

```ts
export type OrchestrationClosing
```

The orchestrator's closing of a wave, restated in full by every `orchestration_done`.

**`OwnerNoteSection`** · `src/wave/wave-record.ts:102` · type · ×2 files · ×4 uses

```ts
export type OwnerNoteSection
```

The owner-notes section an orchestrator's entry marked `owner` goes to: owner_changes, deviations, limits, follow_ups in turn.

**`WaveTaskReview`** · `src/wave/wave-record.ts:93` · type · ×2 files · ×2 uses

```ts
export type WaveTaskReview
```

One review of a task of a wave (`review-each.ts`): `key`/`taskId` the task, `round` the task's round
judged, `tree` the worktree's tree it judged on `base` (the next review's diff starts there while the base stays),
`contracts` the hash of the contracts' text in its prompt (null: none), `change` the patch id of `tree` against
`base`: a later round with the same change takes an approval over unreviewed.

**`baseProof`** · `src/wave/gates-prove.ts:200-209` · function · ×2 files · ×2 uses

```ts
export async function baseProof(repo: string, branch: string, commit: string, origin: string | null, dependencies: SlotDependencies | null, env: RunnerEnv): Promise<string | null>
```

The proof the tasks of a wave on `commit` wait for, null when the tip is known green without one: it has no
`merge_gates`, or a wave's merge produced it. A passed, flaky or running proof of the tip is reused, else one starts
with `dependencies` linked into its worktree (null: none).

**`byStarted`** · `src/wave/wave-views.ts:148-150` · function · ×2 files · ×2 uses

```ts
export function byStarted<Row extends AgentRow>(rows: Row[]): Row[]
```

**`commitSubjects`** · `src/wave/wave-fixes.ts:106-111` · function · ×2 files · ×3 uses

```ts
export async function commitSubjects(repo: string, base: string, tip: string, files: readonly string[]): Promise<string>
```

The subjects of `base..tip`'s commits on `files` as bullets, at most `SUBJECTS_SHOWN`.

**`computeWaveTable`** · `src/wave/wave-table.ts:52-81` · function · ×2 files · ×2 uses

```ts
export async function computeWaveTable(look: WaveLook): Promise<WaveTable>
```

The table of the wave as `look` shows it, computed now.

**`findTask`** · `src/wave/wave-task-steps.ts:51-55` · function · ×2 files · ×6 uses

```ts
export async function findTask(id: string): Promise<TaskRecord>
```

The task whose id is `id` or starts with it; a wave's pending task is refused.

**`findTaskOrPending`** · `src/wave/wave-task-steps.ts:34-46` · function · ×2 files · ×3 uses

```ts
export async function findTaskOrPending(id: string): Promise<TaskRecord | PendingWaveTask>
```

The task whose id is `id` or starts with it: its record, else the first such pending task of the waves.

**`handOver`** · `src/wave/wave-update.ts:255-280` · function · ×2 files · ×2 uses

```ts
export async function handOver(waveId: string, fromTaskId: string, key: string, text: string): Promise<string>
```

A coder's handover (`factory_note`) from its task `fromTaskId` to the task `key` of the same wave: appended to its
`change` (a structured task) or `request` (a text task) while pending, sent as a message while it lives, told to the supervisor (a `note` event) once it ended.

**`isPending`** · `src/wave/wave-task-steps.ts:48` · constant · ×2 files · ×3 uses

```ts
export const isPending
```

**`isWavesAddCall`** · `src/wave/orchestrator-session.ts:24` · constant · ×2 files · ×2 uses

```ts
export const isWavesAddCall
```

An orchestrator's `factory` call adding tasks to its wave (`waves.add`).

**`pokeWave`** · `src/wave/wave-store.ts:101-114` · function · ×2 files · ×2 uses

```ts
export async function pokeWave(id: string, env: RunnerEnv = process.env): Promise<boolean>
```

Makes the wave's runner look at the wave: the marker, then a new runner with `env` (default `process.env`) unless a
live one holds the wave's lock. Resolves with true when it started a runner.

**`proofView`** · `src/wave/gates-prove.ts:112-114` · function · ×2 files · ×2 uses

```ts
export async function proofView(id: string): Promise<ProofView>
```

**`redProof`** · `src/wave/gates-prove.ts:227-231` · function · ×2 files · ×2 uses

```ts
export async function redProof(repo: string, commit: string): Promise<ProofView | undefined>
```

The latest failing proof of `commit` in `repo` while no proof of it passed or runs (`baseProof` would start one).

**`scoutAgentRow`** · `src/wave/wave-views.ts:291-297` · function · ×2 files · ×3 uses

```ts
export function scoutAgentRow({ view, usage, context, firstTurn, sessionIds }: ScoutRead, place: RunPlace, tag: string | null): AgentRow
```

**`stopWaveRunners`** · `src/wave/wave-store.ts:132-134` · function · ×2 files · ×2 uses

```ts
export function stopWaveRunners(id: string): Promise<void>
```

Ends the wave's runners (SIGTERM: the runner cancels its commands and lets the lock go).

**`storeDependencies`** · `src/wave/wave-store.ts:324-328` · function · ×2 files · ×2 uses

```ts
export async function storeDependencies(store: string): Promise<WaveDependency[]>
```

The plan store's dependencies: those of its most recently declared wave that has any; [] when none has.

**`taskWave`** · `src/wave/wave-views.ts:30-40` · function · ×2 files · ×2 uses

```ts
export async function taskWave(record: TaskRecord, known?: WaveFold): Promise<TaskWave>
```

What the task's view reads of its wave (`TaskWave`): null outside one, `removed` when its wave is gone. `known`: the
fold the caller read already (`waveTaskViews`).

**`updateWave`** · `src/wave/wave-update.ts:193-236` · function · ×2 files · ×2 uses

```ts
export async function updateWave(update: WaveUpdate, env: RunnerEnv | undefined, planSteps: Pick<WavePlanSteps, "requireSpecifications">): Promise<{ wave: WaveView; changed: boolean }>
```

`waves.update`: title, request, goal and `after` checked and appended under the log lock as one `update` event.

**`waveContractName`** · `src/wave/contracts.ts:491-493` · function · ×2 files · ×2 uses

```ts
export function waveContractName(tag: string): string
```

The contract of the wave's own decisions and file ownership: `wave-` + its tag in the contract alphabet.

**`wavePath`** · `src/wave/wave-store.ts:63-65` · function · ×2 files · ×5 uses

```ts
export function wavePath(id: string): string
```

**`wavesDir`** · `src/wave/wave-store.ts:47-49` · function · ×2 files · ×2 uses

```ts
export function wavesDir(): string
```

**`writeWaveContract`** · `src/wave/contracts.ts:496-501` · function · ×2 files · ×2 uses

```ts
export async function writeWaveContract(waveId: string, plan: string, name: string, op: unknown): Promise<AppliedContract>
```

The orchestrator's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; the wave lists it from then on.

**`FactoryToolCall`** · `src/wave/wave-process.ts:49` · type · ×1 files · ×2 uses

```ts
export type FactoryToolCall
```

The `factory` tool (`callFactoryTool`) called as the supervisor, or as the wave's orchestrator on its own `wave`: the
runner entry hands it to its stages, actions/ lies above wave.

**`FoldedTask`** · `src/wave/wave-record.ts:213-231` · type · ×1 files · ×1 uses

```ts
export type FoldedTask
```

A wave's task as the log knows it: `started` and `sessionId` set by the `task` event that started it. `dropped`: never
started, and a later `tasks` event dropped it (it could never start, or `tasks.cancel` cancelled it pending); it counts as cancelled.

**`ORCHESTRATION_DONE_TOOL`** · `src/wave/orchestrator.ts:65` · constant · ×1 files · ×6 uses

```ts
export const ORCHESTRATION_DONE_TOOL
```

**`OwnerNote`** · `src/wave/wave-record.ts:104` · type · ×1 files · ×1 uses

```ts
export type OwnerNote
```

An entry of a wave's closing that the owner sees, uses or must decide.

**`Promotion`** · `src/wave/release-promotion.ts:31-44` · interface · ×1 files · ×2 uses

```ts
export interface Promotion
```

**`RECENT_WAVES_MS`** · `src/wave/wave-store.ts:144` · constant · ×1 files · ×1 uses

```ts
export const RECENT_WAVES_MS
```

How long a final wave, from its last write, stays in the default listing and in its repository's index.

**`ReleaseStatus`** · `src/wave/release-promotion.ts:46-62` · interface · ×1 files · ×2 uses

```ts
export interface ReleaseStatus
```

**`RunPlace`** · `src/wave/wave-views.ts:141` · type · ×1 files · ×2 uses

```ts
export type RunPlace
```

Where a run belongs (contract wave-metrics-specification-39/runs).

**`WatchedWorkspaces`** · `src/wave/wave-wait.ts:27` · type · ×1 files · ×1 uses

```ts
export type WatchedWorkspaces
```

The workspaces (exact ids) a `tasks.wait` watches, and the reader of their current view.

**`WaveDecision`** · `src/wave/contracts.ts:41` · type · ×1 files · ×3 uses

```ts
export type WaveDecision
```

One decision of a wave's contract fact `decisions`, with the reason a later reader needs not to undo it.

**`WaveOrchestrator`** · `src/wave/orchestrator-session.ts:55` · type · ×1 files · ×1 uses

```ts
export type WaveOrchestrator
```

A wave's orchestrator session as read once per look: its turns, its summary, its running turn's subject, the questions its
turns answered, its last recorded launch. Subjects come from the turns recorded by the wave's launches.

**`WavePlanSteps`** · `src/wave/wave-declare.ts:108-115` · type · ×1 files · ×1 uses

```ts
export type WavePlanSteps
```

The plan steps of declaring or updating a plan's wave (`WAVE_PLAN_STEPS` in `plan-store.ts`), run where its checks reach them.

**`addWaveTasks`** · `src/wave/wave-declare.ts:201-243` · function · ×1 files · ×1 uses

```ts
export async function addWaveTasks(waveId: string, tasks: unknown[], env: RunnerEnv | undefined)
```

Adds `tasks` (`waves.add`'s, unchecked specs) to the wave `waveId` names and pokes its runner; answers its view.

**`agentRow`** · `src/wave/wave-views.ts:131-135` · function · ×1 files · ×1 uses

```ts
export function agentRow(handle: string, caller: CallerPart, sessions: SessionPart): AgentRow
```

The one row builder of every agent, its run (`AgentRun`, contract `metrics`) included: `handle` (`<type>:<id>`, the
handle of its agent records) names it and its type; `cacheHit` from its usage.

**`appendWaveEvents`** · `src/wave/wave-store.ts:231-246` · function · ×1 files · ×1 uses

```ts
export async function appendWaveEvents(id: string, events: NewWaveEvent[] | ((fold: WaveFold) => NewWaveEvent[] | null | Promise<NewWaveEvent[] | null>)): Promise<WaveEvent[] | null>
```

Appends events to an existing wave in one write under its log's lock. `events` may be a function of the wave's fold
read under that lock (a compare-and-append): it returns the events, or null to append nothing; it may throw, and it
never appends to the same wave (it would wait on the lock it runs inside). Returns the events as written, null when
the function returned null.

**`appendWaveSync`** · `src/wave/wave-store.ts:259-261` · function · ×1 files · ×1 uses

```ts
export async function appendWaveSync(waveId: string, sync: WaveSync): Promise<void>
```

**`applyContract`** · `src/wave/contracts.ts:451-468` · function · ×1 files · ×1 uses

```ts
export async function applyContract(plan: string, name: string, op: unknown, author: { by?: string; orchestrator?: string }): Promise<AppliedContract>
```

`contracts.apply`: one memory-store op on one fact of the contract `name` of the store `plan`, under the contracts
lock; a contract the store lacks is created. The waves listing it are told (`reportContractChange`).

**`awaitsRuling`** · `src/wave/wave-record.ts:173-176` · function · ×1 files · ×1 uses

```ts
export function awaitsRuling(events: readonly WaveEvent[], key: string | null, since: string): boolean
```

Whether the orchestrator of an orchestrated wave rules on the block of task `key` (null: the rejection) since `since`.

**`awaitsWaveRuling`** · `src/wave/wave-record.ts:184-192` · function · ×1 files · ×1 uses

```ts
export function awaitsWaveRuling(stage: WaveStage, isOrchestrated: boolean, events: readonly WaveEvent[]): boolean
```

Whether an orchestrated wave still awaits its orchestrator's ruling on the wave: its rejection, or its own suites
failing (blocked `gates` right after a failed `gate` event). A failed gate proof blocks `building` with no `gate`
event before its stage event and stays the supervisor's, as does `infra`.

**`cancelCheckedTask`** · `src/wave/wave-task-steps.ts:260-263` · function · ×1 files · ×1 uses

```ts
export async function cancelCheckedTask(record: TaskRecord, env: RunnerEnv | undefined): Promise<void>
```

`tasks.cancel` of a started task: its refusal, else cancelled.

**`cancelPendingWaveTask`** · `src/wave/wave-task-steps.ts:69-86` · function · ×1 files · ×1 uses

```ts
export async function cancelPendingWaveTask({ key, wave }: PendingWaveTask, env: RunnerEnv | undefined): Promise<PendingCancel>
```

Drops a wave's pending task in one compare-and-append: a `tasks` event with it `dropped`, and an `update` per task
whose `after` names it, without that key, so they can start instead of being stranded. Then pokes the wave.

**`cancelWave`** · `src/wave/wave-cancel.ts:25-42` · function · ×1 files · ×1 uses

```ts
export async function cancelWave(waveId: string, env: RunnerEnv | undefined): Promise<{ wave: WaveView }>
```

**`coderRow`** · `src/wave/wave-views.ts:285-289` · function · ×1 files · ×1 uses

```ts
export function coderRow(key: string, { view, ownUsage, firstTurnUsage, spent }: TaskLook, place: RunPlace, tag: string | null): AgentRow
```

A started task's agent (coder or documenter), named by its key: its own usage and its time in state `running`.

**`contractCheck`** · `src/wave/contracts.ts:341-372` · function · ×1 files · ×1 uses

```ts
export async function contractCheck(sessionId: string): Promise<string | null>
```

The task runner's look before a coder turn of the task in session `sessionId`: the follow-ups left on its record and
one per contract whose stamp differs from the store's now (the facts that differ, their old text not known). Stores
the new stamps and clears the notes. Null when nothing changed or the task has no contracts.

**`contractKind`** · `src/wave/contracts.ts:72-75` · function · ×1 files · ×1 uses

```ts
export async function contractKind(store: string, name: string): Promise<"facts" | "document" | null>
```

Whether the contract `name` is a directory of facts, one document, or does not exist (null).

**`contractsByStability`** · `src/wave/contracts.ts:134-140` · function · ×1 files · ×1 uses

```ts
export function contractsByStability(names: readonly string[]): string[]
```

The plan's contracts by name, then the wave contracts by name: a wave's own contract changes during the wave, and
name order renders the same bytes for the same contracts (the prompt cache).

**`decisionsFactText`** · `src/wave/contracts.ts:47-51` · function · ×1 files · ×1 uses

```ts
export function decisionsFactText(entries: readonly WaveDecision[]): string
```

The text of a wave contract's `decisions` fact: `- <decision>` then `  Why: <reason>` per entry.

**`decisionsOfFact`** · `src/wave/contracts.ts:54-57` · function · ×1 files · ×1 uses

```ts
export function decisionsOfFact(text: string): string[]
```

The decision texts of a `decisions` fact written by `decisionsFactText`, without their reasons.

**`failingProof`** · `src/wave/gates-prove.ts:222-224` · function · ×1 files · ×1 uses

```ts
export async function failingProof(repo: string, commit: string): Promise<ProofView | undefined>
```

The latest failing proof of `commit` in `repo`, if one ended.

**`isAnsweredAt`** · `src/wave/wave-record.ts:470` · constant · ×1 files · ×1 uses

```ts
export const isAnsweredAt
```

Whether a `message` event follows the event at `index`.

**`isRoundsBlock`** · `src/wave/wave-record.ts:195-197` · function · ×1 files · ×1 uses

```ts
export function isRoundsBlock(task: { state: State | null; reason: string | null; running: boolean; interrupted: boolean }): boolean
```

A wave task's block its orchestrator rules on: its rounds used up (`max_rounds: <gates or review>`) or stopped at the output limit (`output limit`), its runner gone.

**`isWaveId`** · `src/wave/wave-store.ts:43-45` · function · ×1 files · ×1 uses

```ts
export function isWaveId(id: string): boolean
```

**`keptOf`** · `src/wave/wave-kept.ts:17-22` · function · ×1 files · ×1 uses

```ts
export async function keptOf(look: WaveLook): Promise<Kept>
```

The kept record of a final wave from its look: its runs and its tasks' facts, exactly what the look computed, and its table.

**`liveWaveRunners`** · `src/wave/wave-store.ts:126-129` · function · ×1 files · ×1 uses

```ts
export async function liveWaveRunners(id: string): Promise<number[]>
```

The wave's live runner: the holder of its lock (`lockRunner`), named by the wave id; as a list.

**`messageOrchestrator`** · `src/wave/wave-message.ts:25-43` · function · ×1 files · ×1 uses

```ts
export async function messageOrchestrator(waveId: string, message: string, env: RunnerEnv | undefined): Promise<{ wave: WaveView; question: string | null }>
```

**`messageTask`** · `src/wave/wave-task-steps.ts:205-210` · function · ×1 files · ×1 uses

```ts
export async function messageTask(record: TaskRecord, text: string, env: RunnerEnv | undefined, sender?: MessageSender): Promise<void>
```

`tasks.message`: the checks, then the text delivered (a resting task: through a new runner that takes the task lock;
a live runner: handed to it and seen delivered), then its wave poked. `sender` absent: the factory's own delivery.

**`milestoneEnded`** · `src/wave/wave-record.ts:79-81` · function · ×1 files · ×1 uses

```ts
export function milestoneEnded(stages: readonly WaveStage[]): boolean
```

Whether a milestone with its waves at `stages` has ended: every one final and one merged (a milestone with nothing merged was given up).

**`namedTaskId`** · `src/wave/wave-task-steps.ts:104-110` · function · ×1 files · ×6 uses

```ts
export async function namedTaskId({ id, wave, key }: TaskName, action: string): Promise<string>
```

The id of the task `name` names, exactly one way; a name its wave lacks is `not_found`.

**`onlyAdds`** · `src/wave/contracts.ts:271-273` · function · ×1 files · ×1 uses

```ts
export function onlyAdds(changes: readonly ContractChange[]): boolean
```

Whether every change only adds text (a change whose old text is not known is no addition).

**`openOrchestratorQuestionIndex`** · `src/wave/wave-record.ts:473-476` · function · ×1 files · ×1 uses

```ts
export function openOrchestratorQuestionIndex(events: readonly { kind: string }[]): number
```

The index of the orchestrator's last own question that no `message` event follows; -1 when none.

**`orchestratorHome`** · `src/wave/orchestrator.ts:74-76` · function · ×1 files · ×1 uses

```ts
export function orchestratorHome(waveId: string): { dir: string; sessionId: string }
```

The session directory (brief, turn lock) and the session id of the orchestrator of wave `waveId`, beside the wave's reviews; the id holds the wave, so `findSession` finds this wave's session.

**`orchestratorTurnAt`** · `src/wave/wave-record.ts:445-449` · function · ×1 files · ×1 uses

```ts
export function orchestratorTurnAt(events: readonly WaveEvent[], at: string): OrchestratorTurn | null
```

The turn recorded by the wave's latest orchestrator launch at or before `at`; null: none, or one launched without a turn.

**`proofsDir`** · `src/wave/gates-prove.ts:68-70` · function · ×1 files · ×1 uses

```ts
export function proofsDir(): string
```

**`proofsOf`** · `src/wave/gates-prove.ts:152-154` · function · ×1 files · ×1 uses

```ts
export async function proofsOf(origin: string): Promise<ProofView[]>
```

The views of the proofs Pi session `origin` declared.

**`proveBranch`** · `src/wave/gates-prove.ts:189-193` · function · ×1 files · ×1 uses

```ts
export async function proveBranch(repo: string, branch: string, origin: string | null, env: RunnerEnv): Promise<ProofView>
```

`gates.prove`: a proof of `branch`'s tip in `repo` started; answers its view.

**`queueMessage`** · `src/wave/wave-task-steps.ts:225-240` · function · ×1 files · ×1 uses

```ts
export async function queueMessage({ key, wave }: PendingWaveTask, text: string, env: RunnerEnv | undefined, sender: MessageSender): Promise<QueuedMessage>
```

`tasks.message` to a wave's pending task: an `update` event holding the message with its sender line, which
`startWaveTasks` delivers once the task started; a supervisor's is also a wave `message` its orchestrator is told.

**`readContract`** · `src/wave/contracts.ts:98-119` · function · ×1 files · ×1 uses

```ts
export async function readContract(store: string, name: string, withIds = false): Promise<ContractFacts>
```

The facts of the contract `name` (path -> text); an empty map when it does not exist, an error when it cannot be read.

**`readWaveFolds`** · `src/wave/wave-store.ts:354-360` · function · ×1 files · ×1 uses

```ts
export async function readWaveFolds(): Promise<WaveFold[]>
```

The kept fold of every wave linked from `wavesDir()`: one read of its kept fold each while current. A dangling link is left out.

**`readWaveSyncs`** · `src/wave/wave-store.ts:264-266` · function · ×1 files · ×1 uses

```ts
export async function readWaveSyncs(waveId: string): Promise<WaveSync[]>
```

Oldest first; [] when none.

**`releaseStatus`** · `src/wave/release-promotion.ts:119-143` · function · ×1 files · ×1 uses

```ts
export async function releaseStatus(repo: string): Promise<ReleaseStatus>
```

The current release against master's head of the factory's repository `repo`.

**`removeTask`** · `src/wave/wave-task-steps.ts:266-276` · function · ×1 files · ×1 uses

```ts
export async function removeTask(record: TaskRecord, force: boolean): Promise<{ removed: string; dropped: string | null }>
```

`tasks.remove`: its branch and record deleted under the task lock; `dropped` what `force` dropped, or null.

**`removeWaveWithTasks`** · `src/wave/wave-remove.ts:25-82` · function · ×1 files · ×1 uses

```ts
export async function removeWaveWithTasks(waveId: string, force: boolean): Promise<{ removed: string }>
```

**`retryTask`** · `src/wave/wave-task-steps.ts:253-257` · function · ×1 files · ×1 uses

```ts
export async function retryTask(record: TaskRecord, message: string | undefined, env: RunnerEnv | undefined, sender: MessageSender): Promise<void>
```

`tasks.retry`: the checked retry, then `message` sent as `tasks.message` sends it, else its wave poked.

**`retryWave`** · `src/wave/wave-retry.ts:41-86` · function · ×1 files · ×1 uses

```ts
export async function retryWave(waveId: string, env: RunnerEnv | undefined, retryBase: RetryBase): Promise<RetryResult>
```

**`scoutCallerOf`** · `src/wave/scout-caller.ts:30-41` · function · ×1 files · ×1 uses

```ts
export async function scoutCallerOf(dir: string, origin: string | undefined): Promise<{ caller: AgentCaller; plan: string | null; waveOverrides: WaveOverrides | null }>
```

The caller of a scout started in `dir` (a real path), the store of its plan and the overrides of the wave whose models it runs on.

**`sessionPart`** · `src/wave/wave-views.ts:138` · constant · ×1 files · ×1 uses

```ts
export const sessionPart
```

What a row takes from a session file it has: its own calls, a session without a call has zero usage.

**`startLoneTask`** · `src/wave/wave-task-steps.ts:282-292` · function · ×1 files · ×1 uses

```ts
export async function startLoneTask({ cwd, ...input }: Omit<LaunchInput, "target" | "beforeRecord"> & { overrides: StoredSettings; cwd: string | undefined }): Promise<TaskView>
```

`tasks.start`: a task outside a wave launched on the branch checked out in `cwd`, once its models are available;
answers its view.

**`startPromotion`** · `src/wave/release-promotion.ts:155-168` · function · ×1 files · ×1 uses

```ts
export async function startPromotion(repo: string, env: RunnerEnv): Promise<Promotion>
```

`release.promote`: starts the promotion of master's head of `repo`; answers it running.

**`tagPrefix`** · `src/wave/wave-record.ts:74-76` · function · ×1 files · ×1 uses

```ts
export function tagPrefix(tag: string): string
```

A milestone's tag prefix: the tag up to and including its last `/`; a one-segment tag: "".

**`turnsTime`** · `src/wave/orchestrator-session.ts:75-77` · function · ×1 files · ×1 uses

```ts
export function turnsTime(turns: SessionTurn[]): number
```

**`untoldContractChanges`** · `src/wave/wave-record.ts:487-493` · function · ×1 files · ×1 uses

```ts
export function untoldContractChanges(events: readonly WaveEvent[], waveId: string): Extract<WaveEvent, { kind: "contract" }>[]
```

The contract changes no turn of the wave's orchestrator was told yet; never its own writes.

**`untoldMessages`** · `src/wave/wave-record.ts:452-464` · function · ×1 files · ×1 uses

```ts
export function untoldMessages(events: readonly WaveEvent[]): { text: string; question: string | null }[]
```

The supervisor's messages no turn of the orchestrator was told yet, each with the orchestrator's question it answers (null: none).

**`updateTask`** · `src/wave/wave-update.ts:72-132` · function · ×1 files · ×1 uses

```ts
export async function updateTask(update: TaskUpdate, env?: RunnerEnv): Promise<TaskUpdated>
```

`tasks.update`: a pending task's change appended as one `update` event, a started task's body sent to its coder and stored.

**`waitForTasks`** · `src/wave/wave-wait.ts:41-74` · function · ×1 files · ×1 uses

```ts
export async function waitForTasks(watched: Watched, timeoutMs: number, signal: AbortSignal | undefined, workspaces?: WatchedWorkspaces): Promise<WaitAnswer>
```

Polls the watched tasks and waves until all rest, one needs attention, the deadline passes or nothing is watched.
A cancelled task of a watched wave needs no attention: it left the wave, which goes on without it.

**`watchedIds`** · `src/wave/wave-wait.ts:77-89` · function · ×1 files · ×1 uses

```ts
export async function watchedIds(ids: readonly string[]): Promise<Watched>
```

The tasks and gate proofs `ids` name (an id no task has may be a proof's).

**`watchedNothing`** · `src/wave/wave-wait.ts:33` · constant · ×1 files · ×1 uses

```ts
export const watchedNothing: Watched
```

What a wait of workspaces alone watches.

**`watchedTag`** · `src/wave/wave-wait.ts:97-99` · function · ×1 files · ×1 uses

```ts
export function watchedTag(tag: string): Watched
```

The tasks and waves under `tag`.

**`watchedWave`** · `src/wave/wave-wait.ts:92-94` · function · ×1 files · ×1 uses

```ts
export function watchedWave(waveId: string): Watched
```

The wave `waveId` and its tasks.

**`waveClosed`** · `src/wave/wave-record.ts:69` · constant · ×1 files · ×1 uses

```ts
export const waveClosed
```

**`waveDir`** · `src/wave/wave-store.ts:59-61` · function · ×1 files · ×2 uses

```ts
export function waveDir(id: string): string
```

The wave's entry in `wavesDir()`: a link to its home.

**`waveNeedsAttention`** · `src/wave/wave-views.ts:109-111` · function · ×1 files · ×1 uses

```ts
export function waveNeedsAttention(look: { view: WaveView }): boolean
```

It waits for the supervisor (invariant 8): resting `blocked` or interrupted, or stuck
(building, whether or not its runner has rested yet, or queued after a cancelled wave).

**`waveSlotDependencies`** · `src/wave/wave-store.ts:318-321` · function · ×1 files · ×1 uses

```ts
export function waveSlotDependencies(wave: Pick<WaveDeclaration, "plan" | "dependencies">): SlotDependencies | undefined
```

The `.deps` links of a wave's pi-slots: its declaration's dependencies as shared checkouts of its plan; undefined without a plan.

**`waveTable`** · `src/wave/wave-table.ts:35-38` · function · ×1 files · ×1 uses

```ts
export async function waveTable(waveId: string): Promise<WaveTable>
```

The wave `waveId`'s table: its kept one once final, else computed now.

**`waveTasksMerged`** · `src/wave/wave-record.ts:71` · constant · ×1 files · ×1 uses

```ts
export const waveTasksMerged
```

A wave whose tasks are all merged into its branch: a wave after it may start on its change (`afterLook`).

**`withContractsLock`** · `src/wave/contracts.ts:276-278` · function · ×1 files · ×1 uses

```ts
export async function withContractsLock<T>(act: () => Promise<T>): Promise<T>
```

Runs `act` holding the contracts lock (waits for another holder up to `LOCK_WAIT_MS`).

**`writePlanContract`** · `src/wave/contracts.ts:504-506` · function · ×1 files · ×1 uses

```ts
export async function writePlanContract(plan: string, name: string, op: unknown): Promise<AppliedContract>
```

The architect's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; no wave lists it.
