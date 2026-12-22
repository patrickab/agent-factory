# `src/answers.ts`

Closed set of published answer types and shared enumerations (tiers, roles, states, views); imports nothing.

The one home of the types and enumerations clients' answers reach: task State/Settings/AgentLaunch/Usage, TIERS, MODEL_ROLES, TASK_ROLES, THINKING_LEVELS, FINAL_SCOUT_STATES, ROUND_TRIGGERS, wave types (WaveDeclaration, WaveDependency, WaveView, WaveStage, WaveReason), plan types (PlanState, PlanView, PlanAnswer), brainstorm types (BRAINSTORM_RECORDS, graph), AgentRun/AgentRow, the agent table (WaveTable, WaveTableRow, SessionFigures, per-role figures, WaveFlow), the insights answer, the workspace answers, the map.agentView answer, OrchestratorView, tree rows, WavesListAnswer, and ANSWER_VERSIONS. Exported as `agent-factory/answers`.

Provides:
- ANSWER_VERSIONS
- Every answer type and enumeration used across tiers
- AgentType = ModelRole | TaskRole | "committer": the role of a run fact, agent row or insight; TreeRowType = AgentType | "plan" | "wave"
- StoredSettings and SettingsSource ({path: "factory.yaml", branch, commit}): settings.get's stored values and where they come from (contract settings-actions)
- RoundTrigger/ROUND_TRIGGERS, the one list of round triggers
- WaveDependency and the optional WaveDeclaration.dependencies (contract dependency-checkouts): a cross-repository dependency (repo, full commit sha), fixed at declaration
- DecisionOption, DecisionAsk (contract decision-ask): the structured fields of an ask to the supervisor; no listing publishes asks
- UiCheck, UI_CHECK_RESULTS/UiCheckResult (contract review-ui-checks) and the optional WaveReview.uiChecks: a review's UI checks in the preview; absent = no UI review ran
- WaveTable and its row, figures and flow types (contract agent-table)
- WavesListAnswer (with `workspaces: WorkspaceView[]`, the open workspaces of the listing's repository, all without one), BrainstormAnswer, PlanAnswer
- Insights and its parts (FiveNumbers, InsightTask, RoleInsight, InsightOutlier, InsightLane, TrendPoint) (contract insights-answer)
- Insights section types and fields (contract insights-sections): facts, context, runtime, toolInput, overhead, parallelism, failures, probes, waiting, errors, specifications, with TimeShare, RoleContext, RuntimeInsight/RuntimeBreakdown with RUNTIME_PARTS, ToolInputShare, OrchestrationOverhead, ParallelismInsight, ToolFailures, ToolProbes, RoleWaiting, ErrorLog, SpecificationOutcome
- Run-fact enumerations the answer reaches, their one home (src/base/run-facts.ts imports them): CONTEXT_PART_KINDS, GATE_KINDS, PROVIDER_EVENT_KINDS, MapCoverage
- Graph timeline types (contract brainstorm-graph-timeline): GraphTokens with cacheWrite/cacheRead, GraphSpan, GraphCommit, GraphNode.span and .commit
- Workspace answers (contract workspaces): WorkspaceState, WorkspaceView (workspaces.get), WorkspacesListAnswer (workspaces.list), WorkspaceSync (workspaces.sync); TreeRowKind `workspace`
- The map.agentView answer: MAP_VIEW_ROLES, MapViewRole, MapPartKind, MapViewPart, MapAgentView (not versioned: no published answer)

Invariants:
- Imports nothing (clients type-check it without Bun/node/Pi types)
- A removed or retyped key path of a published answer raises its version and regenerates answer-shapes.json
- GraphTokens' four counts never overlap: `input` is the uncached input
- A DecisionAsk has exactly one option with recommended: true; `default`, when set, is one option's label
- A UiCheck has a screenshot exactly when its result is failed
- WorkspaceView carries no version of its own: ANSWER_VERSIONS["workspaces.get"] versions it and is the `version` of WorkspacesListAnswer
- The committer is an AgentType but no ModelRole: it has no model setting (it runs on the scout role's tier)

Facts:
- SessionFigures.waitingMs is time waited on another party (scout results, supervisor answers, a coder's waiting_answer time), never model latency
- SessionFigures.probes is optional: wave tables kept before probes were counted lack it; failedCalls never counts a probe
- GraphNode.span is present on wave, task and agent nodes only; null means not started; an agent's is never null
- Insights.failures and probes null: no tool-failure log covers the scope; errors null: no scope wave covered; specifications null in a wave scope
- WorkspaceView.lastLand's refusal reason `failed` is every refusal but conflict, gates, empty and moved (contract workspace-internals)

## Directory

- [`src/`](../src.md)

## Imported by

- [`scripts/backfill-wave-tables.ts`](../scripts/backfill-wave-tables.ts.md)
- [`src/actions/action.ts`](actions/action.ts.md)
- [`src/actions/actions-brainstorm.ts`](actions/actions-brainstorm.ts.md)
- [`src/actions/actions-contexts.ts`](actions/actions-contexts.ts.md)
- [`src/actions/actions-map.ts`](actions/actions-map.ts.md)
- [`src/actions/actions-plans.ts`](actions/actions-plans.ts.md)
- [`src/actions/actions-scouts.ts`](actions/actions-scouts.ts.md)
- [`src/actions/actions-settings.ts`](actions/actions-settings.ts.md)
- [`src/actions/actions-tasks.ts`](actions/actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](actions/actions-waves.ts.md)
- [`src/actions/actions-workspaces.ts`](actions/actions-workspaces.ts.md)
- [`src/agents/context-launcher.ts`](agents/context-launcher.ts.md)
- [`src/agents/context-map.ts`](agents/context-map.ts.md)
- [`src/agents/metrics.ts`](agents/metrics.ts.md)
- [`src/agents/role-child.ts`](agents/role-child.ts.md)
- [`src/agents/scout-runner.ts`](agents/scout-runner.ts.md)
- [`src/agents/scouts.ts`](agents/scouts.ts.md)
- [`src/agents/session-figures.ts`](agents/session-figures.ts.md)
- [`src/agents/wave-flow.ts`](agents/wave-flow.ts.md)
- [`src/answer-samples.ts`](answer-samples.ts.md)
- [`src/base/decision-ask.ts`](base/decision-ask.ts.md)
- [`src/base/dependency-checkouts.ts`](base/dependency-checkouts.ts.md)
- [`src/base/run-facts.ts`](base/run-facts.ts.md)
- [`src/base/run.ts`](base/run.ts.md)
- [`src/base/settings.ts`](base/settings.ts.md)
- [`src/base/util.ts`](base/util.ts.md)
- [`src/core.ts`](core.ts.md)
- [`src/notify/decisions.ts`](notify/decisions.ts.md)
- [`src/notify/notify.ts`](notify/notify.ts.md)
- [`src/pi/brainstorm-session.ts`](pi/brainstorm-session.ts.md)
- [`src/pi/defaults-command.ts`](pi/defaults-command.ts.md)
- [`src/pi/feedback-tool.ts`](pi/feedback-tool.ts.md)
- [`src/pi/reviewer-tool.ts`](pi/reviewer-tool.ts.md)
- [`src/pi/scout-tool.ts`](pi/scout-tool.ts.md)
- [`src/pi/task-detail-tui.ts`](pi/task-detail-tui.ts.md)
- [`src/pi/task-session.ts`](pi/task-session.ts.md)
- [`src/plan/architect.ts`](plan/architect.ts.md)
- [`src/plan/brainstorm-graph.ts`](plan/brainstorm-graph.ts.md)
- [`src/plan/brainstorm.ts`](plan/brainstorm.ts.md)
- [`src/plan/feedback.ts`](plan/feedback.ts.md)
- [`src/plan/plan-approval.ts`](plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](plan/plan-landing.ts.md)
- [`src/plan/plan-points.ts`](plan/plan-points.ts.md)
- [`src/plan/plan-stage.ts`](plan/plan-stage.ts.md)
- [`src/plan/plan-state.ts`](plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](plan/plan-store.ts.md)
- [`src/plan/plan-views.ts`](plan/plan-views.ts.md)
- [`src/plan/target-sync.ts`](plan/target-sync.ts.md)
- [`src/pool/pi-slot-host.ts`](pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots-folder.ts`](pool/pi-slots-folder.ts.md)
- [`src/pool/test-slots.ts`](pool/test-slots.ts.md)
- [`src/stats/cold-resumes.ts`](stats/cold-resumes.ts.md)
- [`src/stats/insights-errors.ts`](stats/insights-errors.ts.md)
- [`src/stats/insights-roles.ts`](stats/insights-roles.ts.md)
- [`src/stats/insights-runtime.ts`](stats/insights-runtime.ts.md)
- [`src/stats/insights-specs.ts`](stats/insights-specs.ts.md)
- [`src/stats/insights.ts`](stats/insights.ts.md)
- [`src/stats/plan-report.ts`](stats/plan-report.ts.md)
- [`src/task/commit-writer.ts`](task/commit-writer.ts.md)
- [`src/task/core-test-kit.ts`](task/core-test-kit.ts.md)
- [`src/task/launch.ts`](task/launch.ts.md)
- [`src/task/merge.ts`](task/merge.ts.md)
- [`src/task/ops.ts`](task/ops.ts.md)
- [`src/task/output-limits.ts`](task/output-limits.ts.md)
- [`src/task/pipeline.ts`](task/pipeline.ts.md)
- [`src/task/reviewer.ts`](task/reviewer.ts.md)
- [`src/task/runner.ts`](task/runner.ts.md)
- [`src/task/state.ts`](task/state.ts.md)
- [`src/task/task-views.ts`](task/task-views.ts.md)
- [`src/task/tasks.ts`](task/tasks.ts.md)
- [`src/task/thread-task.ts`](task/thread-task.ts.md)
- [`src/task/tool-outbox.ts`](task/tool-outbox.ts.md)
- [`src/views/brainstorm-answer.ts`](views/brainstorm-answer.ts.md)
- [`src/views/cards.ts`](views/cards.ts.md)
- [`src/views/plan-answer.ts`](views/plan-answer.ts.md)
- [`src/views/session-widget.ts`](views/session-widget.ts.md)
- [`src/views/task-detail.ts`](views/task-detail.ts.md)
- [`src/views/tree-input.ts`](views/tree-input.ts.md)
- [`src/views/view-fixtures.ts`](views/view-fixtures.ts.md)
- [`src/views/view-rows.ts`](views/view-rows.ts.md)
- [`src/views/wave-answers.ts`](views/wave-answers.ts.md)
- [`src/wave/orchestrator-session.ts`](wave/orchestrator-session.ts.md)
- [`src/wave/orchestrator.ts`](wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](wave/review-each.ts.md)
- [`src/wave/review-preview.ts`](wave/review-preview.ts.md)
- [`src/wave/role-figures.ts`](wave/role-figures.ts.md)
- [`src/wave/scout-caller.ts`](wave/scout-caller.ts.md)
- [`src/wave/wave-build.ts`](wave/wave-build.ts.md)
- [`src/wave/wave-cancel.ts`](wave/wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](wave/wave-declare.ts.md)
- [`src/wave/wave-fixes.ts`](wave/wave-fixes.ts.md)
- [`src/wave/wave-kept.ts`](wave/wave-kept.ts.md)
- [`src/wave/wave-message.ts`](wave/wave-message.ts.md)
- [`src/wave/wave-process.ts`](wave/wave-process.ts.md)
- [`src/wave/wave-queue.ts`](wave/wave-queue.ts.md)
- [`src/wave/wave-record.ts`](wave/wave-record.ts.md)
- [`src/wave/wave-retry.ts`](wave/wave-retry.ts.md)
- [`src/wave/wave-review.ts`](wave/wave-review.ts.md)
- [`src/wave/wave-runner.ts`](wave/wave-runner.ts.md)
- [`src/wave/wave-store.ts`](wave/wave-store.ts.md)
- [`src/wave/wave-table.ts`](wave/wave-table.ts.md)
- [`src/wave/wave-task-start.ts`](wave/wave-task-start.ts.md)
- [`src/wave/wave-task-steps.ts`](wave/wave-task-steps.ts.md)
- [`src/wave/wave-tasks.ts`](wave/wave-tasks.ts.md)
- [`src/wave/wave-test-kit.ts`](wave/wave-test-kit.ts.md)
- [`src/wave/wave-update.ts`](wave/wave-update.ts.md)
- [`src/wave/wave-views.ts`](wave/wave-views.ts.md)
- [`src/wave/wave-wait.ts`](wave/wave-wait.ts.md)
- [`src/workspace/workspace-land.ts`](workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](workspace/workspace-review-runner.ts.md)
- [`src/workspace/workspace-sync.ts`](workspace/workspace-sync.ts.md)
- [`src/workspace/workspaces.ts`](workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`WaveView`](#interface-WaveView) | interface | ×18 | ×57 | A wave as every client sees it (the contract's shape); the core builds it from the fold and the tasks. | `src/answers.ts:206-259` |
| [`State`](#interface-State) | type | ×16 | ×39 | `waiting_answer`: the coder asked the supervisor (`factory-question`); the next message answers it. `reviewing`: a task… | `src/answers.ts:22` |
| [`WaveStage`](#interface-WaveStage) | type | ×15 | ×35 |  | `src/answers.ts:132` |
| [`AgentLaunch`](#interface-AgentLaunch) | interface | ×14 | ×25 | One agent launch as recorded: the tier picked, the model id that tier resolved to then, the thinking level passed. | `src/answers.ts:36-42` |
| [`Usage`](#interface-Usage) | type | ×14 | ×47 | Tokens and cost (dollars) of model calls; `input` is uncached input tokens. | `src/answers.ts:104` |
| [`TaskRole`](#interface-TaskRole) | type | ×12 | ×18 |  | `src/answers.ts:91` |
| [`PlanState`](#interface-PlanState) | interface | ×11 | ×46 |  | `src/answers.ts:276-292` |
| [`WaveDeclaration`](#interface-WaveDeclaration) | interface | ×11 | ×24 | Line 1 of a wave's file. `base`: the commit the wave branched from; `origin`: the declaring Pi session's id. `after`:… | `src/answers.ts:150-178` |
| [`AgentType`](#interface-AgentType) | type | ×10 | ×19 |  | `src/answers.ts:376` |
| [`Finding`](#interface-Finding) | interface | ×8 | ×21 |  | `src/answers.ts:43-50` |
| [`Tier`](#interface-Tier) | type | ×8 | ×27 |  | `src/answers.ts:94` |
| [`AgentRow`](#interface-AgentRow) | interface | ×7 | ×31 | One agent of a wave or a plan as one row (contract views-data/agent-row): its run and what the views show of it. | `src/answers.ts:664-680` |
| [`StoredSettings`](#interface-StoredSettings) | type | ×7 | ×15 | Settings as stored or given: every key optional. | `src/answers.ts:100` |
| [`TASK_ROLES`](#interface-TASK_ROLES) | constant | ×7 | ×12 | Which system prompt a task's agent starts with; absent: coder. | `src/answers.ts:90` |
| [`WorkspaceView`](#interface-WorkspaceView) | type | ×7 | ×21 | The answer of `workspaces.get`, versioned as `workspaces.get` in `ANSWER_VERSIONS` though it carries no `version`. | `src/answers.ts:797-827` |
| [`ANSWER_VERSIONS`](#interface-ANSWER_VERSIONS) | constant | ×6 | ×10 | The current version of each published answer; a break of `brainstorm.get` raises `waves.list` too, which nests it. | `src/answers.ts:11` |
| [`AgentRun`](#interface-AgentRun) | interface | ×6 | ×20 | One agent, wherever it ran (contract `metrics`). | `src/answers.ts:496-517` |
| [`DecisionAsk`](#interface-DecisionAsk) | type | ×6 | ×8 | The structured fields of an ask to the supervisor. `default`: the label of the option taken when nobody answers. | `src/answers.ts:128` |
| [`MODEL_ROLES`](#interface-MODEL_ROLES) | constant | ×6 | ×6 |  | `src/answers.ts:95` |
| [`WaveTable`](#interface-WaveTable) | interface | ×6 | ×10 |  | `src/answers.ts:482-494` |
| [`BrainstormLook`](#interface-BrainstormLook) | type | ×5 | ×11 |  | `src/answers.ts:350` |
| [`BrainstormRecordName`](#interface-BrainstormRecordName) | type | ×5 | ×17 |  | `src/answers.ts:348` |
| [`PlanSpecification`](#interface-PlanSpecification) | interface | ×5 | ×13 | One brainstorm specification of the plan, as stored on its record; ids `specification-&lt;n>`. | `src/answers.ts:324-335` |
| [`PlanView`](#interface-PlanView) | interface | ×5 | ×17 | A plan's own agents as clients see them: its architect and its scouts (caller kind `plan`), rows above the waves.… | `src/answers.ts:298-305` |
| [`Settings`](#interface-Settings) | interface | ×5 | ×8 |  | `src/answers.ts:24-34` |
| [`Timeout`](#interface-Timeout) | type | ×5 | ×9 | A limit a step ran into: what timed out, after how long. | `src/answers.ts:106` |
| [`Unknown`](#interface-Unknown) | interface | ×5 | ×6 | Data a derivation could not know; `why`: one line. | `src/answers.ts:658-662` |
| [`WaveDependency`](#interface-WaveDependency) | interface | ×5 | ×8 | A cross-repository dependency of a plan wave: the primary checkout of the other repository and the full sha it is… | `src/answers.ts:143` |
| [`WaveReason`](#interface-WaveReason) | type | ×5 | ×9 |  | `src/answers.ts:133` |
| [`WaveTableRow`](#interface-WaveTableRow) | interface | ×5 | ×14 | One agent of a wave. | `src/answers.ts:445-465` |
| [`BRAINSTORM_RECORDS`](#interface-BRAINSTORM_RECORDS) | constant | ×4 | ×10 |  | `src/answers.ts:347` |
| [`FINAL_SCOUT_STATES`](#interface-FINAL_SCOUT_STATES) | constant | ×4 | ×8 |  | `src/answers.ts:120` |
| [`Insights`](#interface-Insights) | interface | ×4 | ×7 | The `insights` answer: every final wave's kept figures (`all`), or one wave's (`wave`). `lanes` only for a wave,… | `src/answers.ts:625-656` |
| [`MinorFinding`](#interface-MinorFinding) | interface | ×4 | ×5 | A minor finding as stored (`TaskView.minors`, `WaveView.minors`): never starts a round, kept with its review's round. | `src/answers.ts:64-71` |
| [`OrchestratorView`](#interface-OrchestratorView) | interface | ×4 | ×4 | A wave's orchestrator as clients see it: a row under its wave's row, and as its detail what it wrote, in order of… | `src/answers.ts:685-702` |
| [`PlanAnswer`](#interface-PlanAnswer) | type | ×4 | ×5 | The answer of `plans.get`. | `src/answers.ts:343` |
| [`THINKING_LEVELS`](#interface-THINKING_LEVELS) | constant | ×4 | ×5 | The thinking levels of a wave's orchestrator, lowest first. | `src/answers.ts:140` |
| [`TIERS`](#interface-TIERS) | constant | ×4 | ×7 | The model tiers a project names; `roles` say which role runs on which. | `src/answers.ts:93` |
| [`ThinkingLevel`](#interface-ThinkingLevel) | type | ×4 | ×15 |  | `src/answers.ts:141` |
| [`UiCheck`](#interface-UiCheck) | interface | ×4 | ×10 | One check a reviewer ran (or could not run) in the task's running preview; it never rejects on its own. | `src/answers.ts:54-62` |
| [`WorkspacesListAnswer`](#interface-WorkspacesListAnswer) | type | ×4 | ×5 | The answer of `workspaces.list`: released workspaces excluded; `version` is `workspaces.get`'s. | `src/answers.ts:829` |
| [`AgentTable`](#interface-AgentTable) | interface | ×3 | ×5 |  | `src/answers.ts:767-775` |
| [`BrainstormAnswer`](#interface-BrainstormAnswer) | type | ×3 | ×4 | The answer of `brainstorm.get` and the `brainstorm` of `waves.list`: the brainstorm's logs and its relation graph. | `src/answers.ts:704` |
| [`CONTEXT_PART_KINDS`](#interface-CONTEXT_PART_KINDS) | constant | ×3 | ×5 | Every kind of part in an agent's first context. | `src/answers.ts:542` |
| [`ContextPartKind`](#interface-ContextPartKind) | type | ×3 | ×9 |  | `src/answers.ts:543` |
| [`FactoryTree`](#interface-FactoryTree) | interface | ×3 | ×3 |  | `src/answers.ts:759-766` |
| [`FiveNumbers`](#interface-FiveNumbers) | type | ×3 | ×3 | Five-number summary of `n` known values; quartiles interpolated linearly between closest ranks (numpy's default). | `src/answers.ts:521` |
| [`GraphNode`](#interface-GraphNode) | type | ×3 | ×17 | `state`: a wave's stage, a task's state, an agent's status; null for a brainstorm record. `cost` (dollars, unrounded)… | `src/answers.ts:371` |
| [`MergeData`](#interface-MergeData) | interface | ×3 | ×4 |  | `src/answers.ts:72-80` |
| [`ModelRole`](#interface-ModelRole) | type | ×3 | ×6 |  | `src/answers.ts:96` |
| [`PointsSummary`](#interface-PointsSummary) | interface | ×3 | ×5 | The counts of a merged wave's points (`points` event, `WaveFold.points`). | `src/answers.ts:263-272` |
| [`ProviderEventKind`](#interface-ProviderEventKind) | type | ×3 | ×5 |  | `src/answers.ts:547` |
| [`SessionFigures`](#interface-SessionFigures) | interface | ×3 | ×9 | What an agent's session files give, summed over its sessions. | `src/answers.ts:389-410` |
| [`SpecificationContracts`](#interface-SpecificationContracts) | type | ×3 | ×7 |  | `src/answers.ts:293` |
| [`TreeRow`](#interface-TreeRow) | interface | ×3 | ×31 |  | `src/answers.ts:717-750` |
| [`WaveOverrides`](#interface-WaveOverrides) | type | ×3 | ×4 | The settings `waves.start` got, stored with the wave. Its tasks start with `models` and `maxRounds` from them, `branch`… | `src/answers.ts:138` |
| [`WaveReview`](#interface-WaveReview) | type | ×3 | ×5 |  | `src/answers.ts:179-191` |
| [`WavesListAnswer`](#interface-WavesListAnswer) | type | ×3 | ×4 | `workspaces`: the open workspaces of the listing's repository, every open one without a repository. | `src/answers.ts:707` |
| [`Window`](#interface-Window) | type | ×3 | ×4 | Which plans the per-task numbers span: `all` and `listed` every plan given (`listed`: a listing's window of `ms`),… | `src/answers.ts:778` |
| [`WorkspaceState`](#interface-WorkspaceState) | type | ×3 | ×6 |  | `src/answers.ts:795` |
| [`ArchitectView`](#interface-ArchitectView) | interface | ×2 | ×3 | The plan's architect: its turns' sessions, cost in dollars. `usage` null: a turn that ran wrote no session file; `time`… | `src/answers.ts:310-320` |
| [`ErrorLog`](#interface-ErrorLog) | type | ×2 | ×3 | Provider events in scope, oldest first; `incidents` count events of kind stop_reason or slow_response, `byProvider`… | `src/answers.ts:605-610` |
| [`FEEDBACK_KINDS`](#interface-FEEDBACK_KINDS) | constant | ×2 | ×2 |  | `src/answers.ts:107` |
| [`FeedbackEntry`](#interface-FeedbackEntry) | interface | ×2 | ×4 |  | `src/answers.ts:109-118` |
| [`GateKind`](#interface-GateKind) | type | ×2 | ×3 |  | `src/answers.ts:545` |
| [`GraphSpan`](#interface-GraphSpan) | type | ×2 | ×3 | ISO times; `end` null while it runs or does not rest, never earlier than `start`. | `src/answers.ts:356` |
| [`InsightOutlier`](#interface-InsightOutlier) | type | ×2 | ×4 | An agent row strictly above its role's `threshold` (Q3 + 1.5 × IQR within the scope); `agent`: its `&lt;type>:&lt;id>`… | `src/answers.ts:525` |
| [`LaunchComposition`](#interface-LaunchComposition) | type | ×2 | ×2 | Launch contexts of a role: chars summed over `launches`, `share` of their sum. | `src/answers.ts:555` |
| [`MapCoverage`](#interface-MapCoverage) | type | ×2 | ×3 | File counts of a repository's map by state. | `src/answers.ts:549` |
| [`NoteData`](#interface-NoteData) | interface | ×2 | ×3 | A coder's note (`factory_note`); `task`: the wave task a handover goes to. | `src/answers.ts:82-88` |
| [`OrchestrationOverhead`](#interface-OrchestrationOverhead) | type | ×2 | ×2 | Rows of roles orchestrator, architect and scout against all rows of the scope; `firstTask`: ms from a wave's start to… | `src/answers.ts:586-589` |
| [`ParallelismInsight`](#interface-ParallelismInsight) | type | ×2 | ×2 |  | `src/answers.ts:593` |
| [`PerTask`](#interface-PerTask) | interface | ×2 | ×1 | Per done task of the window's plans, each over the same tasks: `cost` and `time` the means of the tasks' own,… | `src/answers.ts:783-791` |
| [`RUNTIME_PARTS`](#interface-RUNTIME_PARTS) | constant | ×2 | ×6 | A wave's wall time split so that every instant counts in exactly one part, in this precedence; parts sum to `wallMs`. | `src/answers.ts:565` |
| [`RoleContext`](#interface-RoleContext) | type | ×2 | ×4 | Context cost of a role: tokens from its table rows with figures, `launch` from its agents' launch facts; null: no… | `src/answers.ts:557-562` |
| [`RoleWaiting`](#interface-RoleWaiting) | type | ×2 | ×2 | waitingMs over wallMs of a role's rows with both known; `top`: the 3 rows of highest share, highest first. | `src/answers.ts:601` |
| [`RuntimeBreakdown`](#interface-RuntimeBreakdown) | type | ×2 | ×5 |  | `src/answers.ts:569-575` |
| [`RuntimeInsight`](#interface-RuntimeInsight) | type | ×2 | ×2 | `breakdown` null: the wave predates the run facts; `total`: the covered waves' breakdowns summed, null: none covered. | `src/answers.ts:577-580` |
| [`SettingsSource`](#interface-SettingsSource) | type | ×2 | ×2 | Where a repository's stored settings come from: its `factory.yaml` as committed at the tip of its default branch. | `src/answers.ts:102` |
| [`Severity`](#interface-Severity) | type | ×2 | ×5 |  | `src/answers.ts:23` |
| [`SlotWait`](#interface-SlotWait) | type | ×2 | ×2 | What a runner waits for: a test-slots queue or a pi-slot. | `src/answers.ts:124` |
| [`SpecificationOutcome`](#interface-SpecificationOutcome) | type | ×2 | ×4 | A specification's inputs against its outcome; `inputs` null: its plan has no spec inputs recorded, `durationMs` null… | `src/answers.ts:613-619` |
| [`SpecificationState`](#interface-SpecificationState) | type | ×2 | ×3 | `waves`: the tags of the plan's waves that name the specification, oldest first. `cost`: the sum of their known costs… | `src/answers.ts:339` |
| [`ToolFailures`](#interface-ToolFailures) | type | ×2 | ×2 | Failed calls of a tool, from the tool-failure logs; probes (`SessionFigures.probes`) are no failures. | `src/answers.ts:596` |
| [`ToolInputShare`](#interface-ToolInputShare) | type | ×2 | ×2 | Share of a role's summed tool input tokens (estimated: characters / CHARS_PER_TOKEN); most first. | `src/answers.ts:583` |
| [`ToolProbes`](#interface-ToolProbes) | type | ×2 | ×2 | Probes of a tool, from the tool-failure logs. | `src/answers.ts:598` |
| [`UI_CHECK_RESULTS`](#interface-UI_CHECK_RESULTS) | constant | ×2 | ×3 |  | `src/answers.ts:51` |
| [`WaveGate`](#interface-WaveGate) | type | ×2 | ×4 | `flaky`: the failing test names (else the commands) of the steps that failed and then passed on their rerun; absent… | `src/answers.ts:195` |
| [`WaveMerge`](#interface-WaveMerge) | type | ×2 | ×3 | The commit range that reached the target: the wave's one commit, `to`, with `ref`, the ref that keeps its task commits,… | `src/answers.ts:200` |
| [`WaveState`](#interface-WaveState) | type | ×2 | ×2 |  | `src/answers.ts:341` |
| [`WaveTime`](#interface-WaveTime) | type | ×2 | ×2 | Wall time in ms. Parallel tasks sum, so the parts may exceed `total` (from its first `building` to its end or now). | `src/answers.ts:261` |
| [`WaveUpdate`](#interface-WaveUpdate) | type | ×2 | ×2 | One `update` event as `waves.get` shows it: the task's `key` (null: the wave's own) and the fields it changed. | `src/answers.ts:202` |
| [`WorkspaceSync`](#interface-WorkspaceSync) | type | ×2 | ×2 | The answer of `workspaces.sync`; `reinstalled`: the package directories reinstalled. | `src/answers.ts:831` |
| [`ArchitectTurnView`](#interface-ArchitectTurnView) | type | ×1 | ×1 | `specifications`: a done turn's contracts per specification, else empty. | `src/answers.ts:322` |
| [`BrainstormGraph`](#interface-BrainstormGraph) | type | ×1 | ×2 |  | `src/answers.ts:372` |
| [`BrainstormLog`](#interface-BrainstormLog) | type | ×1 | ×2 |  | `src/answers.ts:349` |
| [`CoderFigures`](#interface-CoderFigures) | interface | ×1 | ×1 |  | `src/answers.ts:411-420` |
| [`DecisionOption`](#interface-DecisionOption) | type | ×1 | ×1 | One way to decide an ask; exactly one option of an ask is `recommended: true`. | `src/answers.ts:126` |
| [`GateTime`](#interface-GateTime) | type | ×1 | ×2 | Summed over gate facts; parallel gates overlap, so not part of the partition. | `src/answers.ts:568` |
| [`GraphCommit`](#interface-GraphCommit) | type | ×1 | ×1 | A merged task's commit: git's short hash and its subject line. | `src/answers.ts:358` |
| [`GraphNodeKind`](#interface-GraphNodeKind) | type | ×1 | ×1 |  | `src/answers.ts:351` |
| [`GraphStatus`](#interface-GraphStatus) | type | ×1 | ×2 |  | `src/answers.ts:352` |
| [`InputTokens`](#interface-InputTokens) | type | ×1 | ×1 | Input tokens by kind, as reported; `uncached` is `Usage.input`. | `src/answers.ts:385` |
| [`InsightLane`](#interface-InsightLane) | type | ×1 | ×1 | One run of a wave on its timeline: ms since the wave began; `endMs` null when its time at work is unknown. | `src/answers.ts:621` |
| [`InsightTask`](#interface-InsightTask) | type | ×1 | ×3 | A task of the scope that left `pending`. `cost`: its own runs and its scouts', its reviews not counted; `rounds`: 0… | `src/answers.ts:523` |
| [`MAP_VIEW_ROLES`](#interface-MAP_VIEW_ROLES) | constant | ×1 | ×1 | `orchestrator` stands for the orchestrator and the architect, `coder` for every role launched on a task's paths. | `src/answers.ts:836` |
| [`MapAgentView`](#interface-MapAgentView) | interface | ×1 | ×1 | `note` only when the map cannot be read: then `parts` is empty. | `src/answers.ts:843-851` |
| [`MapPartKind`](#interface-MapPartKind) | type | ×1 | ×1 | `always`: in every launch context of the role; `on-demand`: in a launch whose goal or task names the directory. | `src/answers.ts:839` |
| [`MapViewPart`](#interface-MapViewPart) | type | ×1 | ×2 | One part as the launch context renders it; `path` the directory of an on-demand part, `""` the root and every always… | `src/answers.ts:841` |
| [`MapViewRole`](#interface-MapViewRole) | type | ×1 | ×1 |  | `src/answers.ts:837` |
| [`OrchestratorFigures`](#interface-OrchestratorFigures) | interface | ×1 | ×1 |  | `src/answers.ts:421-429` |
| [`OutputTokens`](#interface-OutputTokens) | type | ×1 | ×1 | Output tokens by kind. `reasoning`: as the provider reported it (`usage.reasoning`, 0 when absent); `toolArguments`:… | `src/answers.ts:383` |
| [`PLAN_MAP_KEYS`](#interface-PLAN_MAP_KEYS) | constant | ×1 | ×1 |  | `src/answers.ts:714` |
| [`PlanMap`](#interface-PlanMap) | type | ×1 | ×3 | A plan's map numbers, summed over its stores' map reports. | `src/answers.ts:716` |
| [`PlanStageFields`](#interface-PlanStageFields) | type | ×1 | ×2 | What a plan's answers carry of its state besides the waves. | `src/answers.ts:337` |
| [`ReviewerFigures`](#interface-ReviewerFigures) | interface | ×1 | ×2 |  | `src/answers.ts:430-439` |
| [`RoleInsight`](#interface-RoleInsight) | interface | ×1 | ×2 | One role's rows of the scope. `tokensByKind`: its rows' tokens by kind (`reasoning` is part of `output`); `cost` a… | `src/answers.ts:527-540` |
| [`RoleSum`](#interface-RoleSum) | interface | ×1 | ×1 | Rows of one role summed: `figures` summed (`peakContext` the largest), null when no row has figures; `wallMs` and… | `src/answers.ts:467-472` |
| [`Roles`](#interface-Roles) | type | ×1 | ×1 |  | `src/answers.ts:98` |
| [`RoundTrigger`](#interface-RoundTrigger) | type | ×1 | ×2 |  | `src/answers.ts:380` |
| [`RuntimePart`](#interface-RuntimePart) | type | ×1 | ×10 |  | `src/answers.ts:566` |
| [`SLOT_NAMES`](#interface-SLOT_NAMES) | constant | ×1 | ×1 |  | `src/answers.ts:121` |
| [`ScoutFigures`](#interface-ScoutFigures) | interface | ×1 | ×1 |  | `src/answers.ts:440-443` |
| [`ScoutRow`](#interface-ScoutRow) | type | ×1 | ×1 | A scout as a view row: `usage` its own calls (cost in dollars, unrounded; null: unknown), `context` the tokens its… | `src/answers.ts:204` |
| [`ScoutState`](#interface-ScoutState) | type | ×1 | ×4 |  | `src/answers.ts:119` |
| [`SlotName`](#interface-SlotName) | type | ×1 | ×3 |  | `src/answers.ts:122` |
| [`TierModels`](#interface-TierModels) | type | ×1 | ×1 |  | `src/answers.ts:97` |
| [`TimeShare`](#interface-TimeShare) | type | ×1 | ×2 | ms and its share (0..1) of the whole it is part of; share null when that whole is 0. | `src/answers.ts:552` |
| [`ToolUse`](#interface-ToolUse) | type | ×1 | ×2 | One tool's calls by one agent: `outTokens` their arguments written, `inTokens` their results read, both estimated. | `src/answers.ts:387` |
| [`TreeHeader`](#interface-TreeHeader) | interface | ×1 | ×1 |  | `src/answers.ts:751-758` |
| [`TreeMark`](#interface-TreeMark) | type | ×1 | ×8 |  | `src/answers.ts:711` |
| [`TrendPoint`](#interface-TrendPoint) | type | ×1 | ×1 | One landed plan's waves in scope, per done task; every per-task figure is null at 0 done tasks. | `src/answers.ts:623` |
| [`TypeTotal`](#interface-TypeTotal) | type | ×1 | ×1 |  | `src/answers.ts:776` |
| [`UiCheckResult`](#interface-UiCheckResult) | type | ×1 | ×2 |  | `src/answers.ts:52` |
| [`WaveFlow`](#interface-WaveFlow) | interface | ×1 | ×4 | How the wave's time flowed between its tasks and agents. | `src/answers.ts:474-481` |
| [`WaveParallelism`](#interface-WaveParallelism) | type | ×1 | ×1 | Sum of a wave's rows' known wallMs over its wall time; `coders*` from the table's flow. | `src/answers.ts:592` |
| [`WaveTaskState`](#interface-WaveTaskState) | type | ×1 | ×1 |  | `src/answers.ts:340` |
| [`BrainstormItem`](#interface-BrainstormItem) | type | ×0 | ×0 | A brainstorm record's item as memory-store stores it: its record's fields beside these. | `src/answers.ts:13` |
| [`ErrorRow`](#interface-ErrorRow) | type | ×0 | ×0 |  | `src/answers.ts:603` |
| [`FeedbackKind`](#interface-FeedbackKind) | type | ×0 | ×0 |  | `src/answers.ts:108` |
| [`GATE_KINDS`](#interface-GATE_KINDS) | constant | ×0 | ×0 |  | `src/answers.ts:544` |
| [`GraphAgent`](#interface-GraphAgent) | type | ×0 | ×0 | An agent node's launch (null while none is recorded), first-request cache share and its `contexts.get` handle. | `src/answers.ts:360` |
| [`GraphTokens`](#interface-GraphTokens) | type | ×0 | ×0 | `input` the uncached input: the four never overlap. | `src/answers.ts:354` |
| [`PROVIDER_EVENT_KINDS`](#interface-PROVIDER_EVENT_KINDS) | constant | ×0 | ×0 |  | `src/answers.ts:546` |
| [`ROUND_TRIGGERS`](#interface-ROUND_TRIGGERS) | constant | ×0 | ×0 | What opened a task's round. | `src/answers.ts:379` |
| [`TreeCount`](#interface-TreeCount) | type | ×0 | ×0 | `&lt;done>/&lt;total> tasks` or `&lt;done>/&lt;total> specifications`. | `src/answers.ts:713` |
| [`TreeRowKind`](#interface-TreeRowKind) | type | ×0 | ×0 |  | `src/answers.ts:708` |
| [`TreeRowType`](#interface-TreeRowType) | type | ×0 | ×0 | The type column: an agent's role, or the stage of a row that is no single agent. | `src/answers.ts:710` |

<a id="interface-WaveView"></a>

**`WaveView`** · `src/answers.ts:206-259` · interface · ×18 files · ×57 uses

```ts
export interface WaveView extends Omit<WaveDeclaration, "overrides" | "after" | "base" | "contracts">
```

A wave as every client sees it (the contract's shape); the core builds it from the fold and the tasks.

<a id="interface-State"></a>

**`State`** · `src/answers.ts:22` · type · ×16 files · ×39 uses

```ts
export type State
```

`waiting_answer`: the coder asked the supervisor (`factory-question`); the next message answers it. `reviewing`: a
task of a wave passed its gates and waits for the wave's reviewer (`review-each.ts`), whose
verdict comes as `/factory reviewed`.

<a id="interface-WaveStage"></a>

**`WaveStage`** · `src/answers.ts:132` · type · ×15 files · ×35 uses

```ts
export type WaveStage
```

<a id="interface-AgentLaunch"></a>

**`AgentLaunch`** · `src/answers.ts:36-42` · interface · ×14 files · ×25 uses

```ts
export interface AgentLaunch
```

One agent launch as recorded: the tier picked, the model id that tier resolved to then, the thinking level passed.

<a id="interface-Usage"></a>

**`Usage`** · `src/answers.ts:104` · type · ×14 files · ×47 uses

```ts
export type Usage
```

Tokens and cost (dollars) of model calls; `input` is uncached input tokens.

<a id="interface-TaskRole"></a>

**`TaskRole`** · `src/answers.ts:91` · type · ×12 files · ×18 uses

```ts
export type TaskRole
```

<a id="interface-PlanState"></a>

**`PlanState`** · `src/answers.ts:276-292` · interface · ×11 files · ×46 uses

```ts
export interface PlanState
```

<a id="interface-WaveDeclaration"></a>

**`WaveDeclaration`** · `src/answers.ts:150-178` · interface · ×11 files · ×24 uses

```ts
export interface WaveDeclaration
```

Line 1 of a wave's file. `base`: the commit the wave branched from; `origin`: the declaring Pi session's id. `after`:
the ids of the waves it waits for (absent: none); such a wave is declared `queued`, its branch cut at the target's
tip: its `start` event moves it to the target's tip or to a stack commit of the waves it is stacked on, its new `base`.
A wave without `after` starts at once on `base`, even while its `proof` runs: its tasks wait for the proof to pass.

<a id="interface-AgentType"></a>

**`AgentType`** · `src/answers.ts:376` · type · ×10 files · ×19 uses

```ts
export type AgentType
```

<a id="interface-Finding"></a>

**`Finding`** · `src/answers.ts:43-50` · interface · ×8 files · ×21 uses

```ts
export interface Finding
```

<a id="interface-Tier"></a>

**`Tier`** · `src/answers.ts:94` · type · ×8 files · ×27 uses

```ts
export type Tier
```

<a id="interface-AgentRow"></a>

**`AgentRow`** · `src/answers.ts:664-680` · interface · ×7 files · ×31 uses

```ts
export interface AgentRow extends AgentRun
```

One agent of a wave or a plan as one row (contract views-data/agent-row): its run and what the views show of it.

<a id="interface-StoredSettings"></a>

**`StoredSettings`** · `src/answers.ts:100` · type · ×7 files · ×15 uses

```ts
export type StoredSettings
```

Settings as stored or given: every key optional.

<a id="interface-TASK_ROLES"></a>

**`TASK_ROLES`** · `src/answers.ts:90` · constant · ×7 files · ×12 uses

```ts
export const TASK_ROLES
```

Which system prompt a task's agent starts with; absent: coder.

<a id="interface-WorkspaceView"></a>

**`WorkspaceView`** · `src/answers.ts:797-827` · type · ×7 files · ×21 uses

```ts
export type WorkspaceView
```

The answer of `workspaces.get`, versioned as `workspaces.get` in `ANSWER_VERSIONS` though it carries no `version`.

<a id="interface-ANSWER_VERSIONS"></a>

**`ANSWER_VERSIONS`** · `src/answers.ts:11` · constant · ×6 files · ×10 uses

```ts
export const ANSWER_VERSIONS
```

The current version of each published answer; a break of `brainstorm.get` raises `waves.list` too, which nests it.

<a id="interface-AgentRun"></a>

**`AgentRun`** · `src/answers.ts:496-517` · interface · ×6 files · ×20 uses

```ts
export interface AgentRun
```

One agent, wherever it ran (contract `metrics`).

<a id="interface-DecisionAsk"></a>

**`DecisionAsk`** · `src/answers.ts:128` · type · ×6 files · ×8 uses

```ts
export type DecisionAsk
```

The structured fields of an ask to the supervisor. `default`: the label of the option taken when nobody answers.

<a id="interface-MODEL_ROLES"></a>

**`MODEL_ROLES`** · `src/answers.ts:95` · constant · ×6 files · ×6 uses

```ts
export const MODEL_ROLES
```

<a id="interface-WaveTable"></a>

**`WaveTable`** · `src/answers.ts:482-494` · interface · ×6 files · ×10 uses

```ts
export interface WaveTable
```

<a id="interface-BrainstormLook"></a>

**`BrainstormLook`** · `src/answers.ts:350` · type · ×5 files · ×11 uses

```ts
export type BrainstormLook
```

<a id="interface-BrainstormRecordName"></a>

**`BrainstormRecordName`** · `src/answers.ts:348` · type · ×5 files · ×17 uses

```ts
export type BrainstormRecordName
```

<a id="interface-PlanSpecification"></a>

**`PlanSpecification`** · `src/answers.ts:324-335` · interface · ×5 files · ×13 uses

```ts
export interface PlanSpecification
```

One brainstorm specification of the plan, as stored on its record; ids `specification-<n>`.

<a id="interface-PlanView"></a>

**`PlanView`** · `src/answers.ts:298-305` · interface · ×5 files · ×17 uses

```ts
export interface PlanView
```

A plan's own agents as clients see them: its architect and its scouts (caller kind `plan`), rows above the waves.
`usage`: `runsUsage` of its agents, cost in dollars; null: none known.

<a id="interface-Settings"></a>

**`Settings`** · `src/answers.ts:24-34` · interface · ×5 files · ×8 uses

```ts
export interface Settings
```

<a id="interface-Timeout"></a>

**`Timeout`** · `src/answers.ts:106` · type · ×5 files · ×9 uses

```ts
export type Timeout
```

A limit a step ran into: what timed out, after how long.

<a id="interface-Unknown"></a>

**`Unknown`** · `src/answers.ts:658-662` · interface · ×5 files · ×6 uses

```ts
export interface Unknown
```

Data a derivation could not know; `why`: one line.

<a id="interface-WaveDependency"></a>

**`WaveDependency`** · `src/answers.ts:143` · interface · ×5 files · ×8 uses

```ts
export interface WaveDependency
```

A cross-repository dependency of a plan wave: the primary checkout of the other repository and the full sha it is provided at.

<a id="interface-WaveReason"></a>

**`WaveReason`** · `src/answers.ts:133` · type · ×5 files · ×9 uses

```ts
export type WaveReason
```

<a id="interface-WaveTableRow"></a>

**`WaveTableRow`** · `src/answers.ts:445-465` · interface · ×5 files · ×14 uses

```ts
export interface WaveTableRow
```

One agent of a wave.

<a id="interface-BRAINSTORM_RECORDS"></a>

**`BRAINSTORM_RECORDS`** · `src/answers.ts:347` · constant · ×4 files · ×10 uses

```ts
export const BRAINSTORM_RECORDS
```

<a id="interface-FINAL_SCOUT_STATES"></a>

**`FINAL_SCOUT_STATES`** · `src/answers.ts:120` · constant · ×4 files · ×8 uses

```ts
export const FINAL_SCOUT_STATES: readonly ScoutState[]
```

<a id="interface-Insights"></a>

**`Insights`** · `src/answers.ts:625-656` · interface · ×4 files · ×7 uses

```ts
export interface Insights
```

The `insights` answer: every final wave's kept figures (`all`), or one wave's (`wave`). `lanes` only for a wave, `trend` only for all.

<a id="interface-MinorFinding"></a>

**`MinorFinding`** · `src/answers.ts:64-71` · interface · ×4 files · ×5 uses

```ts
export interface MinorFinding
```

A minor finding as stored (`TaskView.minors`, `WaveView.minors`): never starts a round, kept with its review's round.

<a id="interface-OrchestratorView"></a>

**`OrchestratorView`** · `src/answers.ts:685-702` · interface · ×4 files · ×4 uses

```ts
export interface OrchestratorView
```

A wave's orchestrator as clients see it: a row under its wave's row, and as its detail what it wrote, in order of
writing. `context`: the tokens its session holds now.

<a id="interface-PlanAnswer"></a>

**`PlanAnswer`** · `src/answers.ts:343` · type · ×4 files · ×5 uses

```ts
export type PlanAnswer
```

The answer of `plans.get`.

<a id="interface-THINKING_LEVELS"></a>

**`THINKING_LEVELS`** · `src/answers.ts:140` · constant · ×4 files · ×5 uses

```ts
export const THINKING_LEVELS
```

The thinking levels of a wave's orchestrator, lowest first.

<a id="interface-TIERS"></a>

**`TIERS`** · `src/answers.ts:93` · constant · ×4 files · ×7 uses

```ts
export const TIERS
```

The model tiers a project names; `roles` say which role runs on which.

<a id="interface-ThinkingLevel"></a>

**`ThinkingLevel`** · `src/answers.ts:141` · type · ×4 files · ×15 uses

```ts
export type ThinkingLevel
```

<a id="interface-UiCheck"></a>

**`UiCheck`** · `src/answers.ts:54-62` · interface · ×4 files · ×10 uses

```ts
export interface UiCheck
```

One check a reviewer ran (or could not run) in the task's running preview; it never rejects on its own.

<a id="interface-WorkspacesListAnswer"></a>

**`WorkspacesListAnswer`** · `src/answers.ts:829` · type · ×4 files · ×5 uses

```ts
export type WorkspacesListAnswer
```

The answer of `workspaces.list`: released workspaces excluded; `version` is `workspaces.get`'s.

<a id="interface-AgentTable"></a>

**`AgentTable`** · `src/answers.ts:767-775` · interface · ×3 files · ×5 uses

```ts
export interface AgentTable
```

<a id="interface-BrainstormAnswer"></a>

**`BrainstormAnswer`** · `src/answers.ts:704` · type · ×3 files · ×4 uses

```ts
export type BrainstormAnswer
```

The answer of `brainstorm.get` and the `brainstorm` of `waves.list`: the brainstorm's logs and its relation graph.

<a id="interface-CONTEXT_PART_KINDS"></a>

**`CONTEXT_PART_KINDS`** · `src/answers.ts:542` · constant · ×3 files · ×5 uses

```ts
export const CONTEXT_PART_KINDS
```

Every kind of part in an agent's first context.

<a id="interface-ContextPartKind"></a>

**`ContextPartKind`** · `src/answers.ts:543` · type · ×3 files · ×9 uses

```ts
export type ContextPartKind
```

<a id="interface-FactoryTree"></a>

**`FactoryTree`** · `src/answers.ts:759-766` · interface · ×3 files · ×3 uses

```ts
export interface FactoryTree
```

<a id="interface-FiveNumbers"></a>

**`FiveNumbers`** · `src/answers.ts:521` · type · ×3 files · ×3 uses

```ts
export type FiveNumbers
```

Five-number summary of `n` known values; quartiles interpolated linearly between closest ranks (numpy's default).

<a id="interface-GraphNode"></a>

**`GraphNode`** · `src/answers.ts:371` · type · ×3 files · ×17 uses

```ts
export type GraphNode
```

`state`: a wave's stage, a task's state, an agent's status; null for a brainstorm record.
`cost` (dollars, unrounded) and `tokens`: an agent's own; a plan's, wave's and task's those of the agents below it; null: unknown.
`needsOwnerCount` (roots only): nodes needing the owner in the root's subtree, the root included.
`span` (wave, task and agent nodes only): null while the wave or task has not started; an agent's is never null.
`commit` (task nodes only): present once the task's change merged.
`from` of an agent: the node it worked for; a plan's own agents list every wave of the plan's specifications (its
plan record while there is none). Agents of one first `from` are listed by `span.start`. An orchestrator's and a
reviewer's `title` is "".

<a id="interface-MergeData"></a>

**`MergeData`** · `src/answers.ts:72-80` · interface · ×3 files · ×4 uses

```ts
export interface MergeData
```

<a id="interface-ModelRole"></a>

**`ModelRole`** · `src/answers.ts:96` · type · ×3 files · ×6 uses

```ts
export type ModelRole
```

<a id="interface-PointsSummary"></a>

**`PointsSummary`** · `src/answers.ts:263-272` · interface · ×3 files · ×5 uses

```ts
export interface PointsSummary
```

The counts of a merged wave's points (`points` event, `WaveFold.points`).

<a id="interface-ProviderEventKind"></a>

**`ProviderEventKind`** · `src/answers.ts:547` · type · ×3 files · ×5 uses

```ts
export type ProviderEventKind
```

<a id="interface-SessionFigures"></a>

**`SessionFigures`** · `src/answers.ts:389-410` · interface · ×3 files · ×9 uses

```ts
export interface SessionFigures
```

What an agent's session files give, summed over its sessions.

<a id="interface-SpecificationContracts"></a>

**`SpecificationContracts`** · `src/answers.ts:293` · type · ×3 files · ×7 uses

```ts
export type SpecificationContracts
```

<a id="interface-TreeRow"></a>

**`TreeRow`** · `src/answers.ts:717-750` · interface · ×3 files · ×31 uses

```ts
export interface TreeRow
```

<a id="interface-WaveOverrides"></a>

**`WaveOverrides`** · `src/answers.ts:138` · type · ×3 files · ×4 uses

```ts
export type WaveOverrides
```

The settings `waves.start` got, stored with the wave. Its tasks start with `models` and `maxRounds` from them,
`branch` = the wave's branch. A declaration recorded with `squash` keeps the key; nothing reads it.

<a id="interface-WaveReview"></a>

**`WaveReview`** · `src/answers.ts:179-191` · type · ×3 files · ×5 uses

```ts
export type WaveReview
```

<a id="interface-WavesListAnswer"></a>

**`WavesListAnswer`** · `src/answers.ts:707` · type · ×3 files · ×4 uses

```ts
export type WavesListAnswer
```

`workspaces`: the open workspaces of the listing's repository, every open one without a repository.

<a id="interface-Window"></a>

**`Window`** · `src/answers.ts:778` · type · ×3 files · ×4 uses

```ts
export type Window
```

Which plans the per-task numbers span: `all` and `listed` every plan given (`listed`: a listing's window of `ms`), `plans` the newest `n`.

<a id="interface-WorkspaceState"></a>

**`WorkspaceState`** · `src/answers.ts:795` · type · ×3 files · ×6 uses

```ts
export type WorkspaceState
```

<a id="interface-ArchitectView"></a>

**`ArchitectView`** · `src/answers.ts:310-320` · interface · ×2 files · ×3 uses

```ts
export interface ArchitectView
```

The plan's architect: its turns' sessions, cost in dollars. `usage` null: a turn that ran wrote no session file;
`time` (ms) null: an interrupted turn has none to end at.

<a id="interface-ErrorLog"></a>

**`ErrorLog`** · `src/answers.ts:605-610` · type · ×2 files · ×3 uses

```ts
export type ErrorLog
```

Provider events in scope, oldest first; `incidents` count events of kind stop_reason or slow_response, `byProvider` them per provider ("unknown" for null).

<a id="interface-FEEDBACK_KINDS"></a>

**`FEEDBACK_KINDS`** · `src/answers.ts:107` · constant · ×2 files · ×2 uses

```ts
export const FEEDBACK_KINDS
```

<a id="interface-FeedbackEntry"></a>

**`FeedbackEntry`** · `src/answers.ts:109-118` · interface · ×2 files · ×4 uses

```ts
export interface FeedbackEntry
```

<a id="interface-GateKind"></a>

**`GateKind`** · `src/answers.ts:545` · type · ×2 files · ×3 uses

```ts
export type GateKind
```

<a id="interface-GraphSpan"></a>

**`GraphSpan`** · `src/answers.ts:356` · type · ×2 files · ×3 uses

```ts
export type GraphSpan
```

ISO times; `end` null while it runs or does not rest, never earlier than `start`.

<a id="interface-InsightOutlier"></a>

**`InsightOutlier`** · `src/answers.ts:525` · type · ×2 files · ×4 uses

```ts
export type InsightOutlier
```

An agent row strictly above its role's `threshold` (Q3 + 1.5 × IQR within the scope); `agent`: its `<type>:<id>` handle. Never on cost.

<a id="interface-LaunchComposition"></a>

**`LaunchComposition`** · `src/answers.ts:555` · type · ×2 files · ×2 uses

```ts
export type LaunchComposition
```

Launch contexts of a role: chars summed over `launches`, `share` of their sum.

<a id="interface-MapCoverage"></a>

**`MapCoverage`** · `src/answers.ts:549` · type · ×2 files · ×3 uses

```ts
export type MapCoverage
```

File counts of a repository's map by state.

<a id="interface-NoteData"></a>

**`NoteData`** · `src/answers.ts:82-88` · interface · ×2 files · ×3 uses

```ts
export interface NoteData
```

A coder's note (`factory_note`); `task`: the wave task a handover goes to.

<a id="interface-OrchestrationOverhead"></a>

**`OrchestrationOverhead`** · `src/answers.ts:586-589` · type · ×2 files · ×2 uses

```ts
export type OrchestrationOverhead
```

Rows of roles orchestrator, architect and scout against all rows of the scope; `firstTask`: ms from a wave's start to its first task's start.

<a id="interface-ParallelismInsight"></a>

**`ParallelismInsight`** · `src/answers.ts:593` · type · ×2 files · ×2 uses

```ts
export type ParallelismInsight
```

<a id="interface-PerTask"></a>

**`PerTask`** · `src/answers.ts:783-791` · interface · ×2 files · ×1 uses

```ts
export interface PerTask
```

Per done task of the window's plans, each over the same tasks: `cost` and `time` the means of the tasks' own,
`allInCost` the plans' whole cost, `throughput` the plans' durations; null without a done task or with an unknown member.

<a id="interface-RUNTIME_PARTS"></a>

**`RUNTIME_PARTS`** · `src/answers.ts:565` · constant · ×2 files · ×6 uses

```ts
export const RUNTIME_PARTS
```

A wave's wall time split so that every instant counts in exactly one part, in this precedence; parts sum to `wallMs`.

<a id="interface-RoleContext"></a>

**`RoleContext`** · `src/answers.ts:557-562` · type · ×2 files · ×4 uses

```ts
export type RoleContext
```

Context cost of a role: tokens from its table rows with figures, `launch` from its agents' launch facts; null: no launch recorded in scope.

<a id="interface-RoleWaiting"></a>

**`RoleWaiting`** · `src/answers.ts:601` · type · ×2 files · ×2 uses

```ts
export type RoleWaiting
```

waitingMs over wallMs of a role's rows with both known; `top`: the 3 rows of highest share, highest first.

<a id="interface-RuntimeBreakdown"></a>

**`RuntimeBreakdown`** · `src/answers.ts:569-575` · type · ×2 files · ×5 uses

```ts
export type RuntimeBreakdown
```

<a id="interface-RuntimeInsight"></a>

**`RuntimeInsight`** · `src/answers.ts:577-580` · type · ×2 files · ×2 uses

```ts
export type RuntimeInsight
```

`breakdown` null: the wave predates the run facts; `total`: the covered waves' breakdowns summed, null: none covered.

<a id="interface-SettingsSource"></a>

**`SettingsSource`** · `src/answers.ts:102` · type · ×2 files · ×2 uses

```ts
export type SettingsSource
```

Where a repository's stored settings come from: its `factory.yaml` as committed at the tip of its default branch.

<a id="interface-Severity"></a>

**`Severity`** · `src/answers.ts:23` · type · ×2 files · ×5 uses

```ts
export type Severity
```

<a id="interface-SlotWait"></a>

**`SlotWait`** · `src/answers.ts:124` · type · ×2 files · ×2 uses

```ts
export type SlotWait
```

What a runner waits for: a test-slots queue or a pi-slot.

<a id="interface-SpecificationOutcome"></a>

**`SpecificationOutcome`** · `src/answers.ts:613-619` · type · ×2 files · ×4 uses

```ts
export type SpecificationOutcome
```

A specification's inputs against its outcome; `inputs` null: its plan has no spec inputs recorded, `durationMs` null while a wave runs.

<a id="interface-SpecificationState"></a>

**`SpecificationState`** · `src/answers.ts:339` · type · ×2 files · ×3 uses

```ts
export type SpecificationState
```

`waves`: the tags of the plan's waves that name the specification, oldest first. `cost`: the sum of their known costs (dollars), null when none is known.

<a id="interface-ToolFailures"></a>

**`ToolFailures`** · `src/answers.ts:596` · type · ×2 files · ×2 uses

```ts
export type ToolFailures
```

Failed calls of a tool, from the tool-failure logs; probes (`SessionFigures.probes`) are no failures.

<a id="interface-ToolInputShare"></a>

**`ToolInputShare`** · `src/answers.ts:583` · type · ×2 files · ×2 uses

```ts
export type ToolInputShare
```

Share of a role's summed tool input tokens (estimated: characters / CHARS_PER_TOKEN); most first.

<a id="interface-ToolProbes"></a>

**`ToolProbes`** · `src/answers.ts:598` · type · ×2 files · ×2 uses

```ts
export type ToolProbes
```

Probes of a tool, from the tool-failure logs.

<a id="interface-UI_CHECK_RESULTS"></a>

**`UI_CHECK_RESULTS`** · `src/answers.ts:51` · constant · ×2 files · ×3 uses

```ts
export const UI_CHECK_RESULTS
```

<a id="interface-WaveGate"></a>

**`WaveGate`** · `src/answers.ts:195` · type · ×2 files · ×4 uses

```ts
export type WaveGate
```

`flaky`: the failing test names (else the commands) of the steps that failed and then passed on their rerun; absent when none.

<a id="interface-WaveMerge"></a>

**`WaveMerge`** · `src/answers.ts:200` · type · ×2 files · ×3 uses

```ts
export type WaveMerge
```

The commit range that reached the target: the wave's one commit, `to`, with `ref`, the ref that keeps its task
commits, and `commits`, how many. A wave recorded before every wave landed as one commit has neither.

<a id="interface-WaveState"></a>

**`WaveState`** · `src/answers.ts:341` · type · ×2 files · ×2 uses

```ts
export type WaveState
```

<a id="interface-WaveTime"></a>

**`WaveTime`** · `src/answers.ts:261` · type · ×2 files · ×2 uses

```ts
export type WaveTime
```

Wall time in ms. Parallel tasks sum, so the parts may exceed `total` (from its first `building` to its end or now).

<a id="interface-WaveUpdate"></a>

**`WaveUpdate`** · `src/answers.ts:202` · type · ×2 files · ×2 uses

```ts
export type WaveUpdate
```

One `update` event as `waves.get` shows it: the task's `key` (null: the wave's own) and the fields it changed.

<a id="interface-WorkspaceSync"></a>

**`WorkspaceSync`** · `src/answers.ts:831` · type · ×2 files · ×2 uses

```ts
export type WorkspaceSync
```

The answer of `workspaces.sync`; `reinstalled`: the package directories reinstalled.

<a id="interface-ArchitectTurnView"></a>

**`ArchitectTurnView`** · `src/answers.ts:322` · type · ×1 files · ×1 uses

```ts
export type ArchitectTurnView
```

`specifications`: a done turn's contracts per specification, else empty.

<a id="interface-BrainstormGraph"></a>

**`BrainstormGraph`** · `src/answers.ts:372` · type · ×1 files · ×2 uses

```ts
export type BrainstormGraph
```

<a id="interface-BrainstormLog"></a>

**`BrainstormLog`** · `src/answers.ts:349` · type · ×1 files · ×2 uses

```ts
export type BrainstormLog
```

<a id="interface-CoderFigures"></a>

**`CoderFigures`** · `src/answers.ts:411-420` · interface · ×1 files · ×1 uses

```ts
export interface CoderFigures
```

<a id="interface-DecisionOption"></a>

**`DecisionOption`** · `src/answers.ts:126` · type · ×1 files · ×1 uses

```ts
export type DecisionOption
```

One way to decide an ask; exactly one option of an ask is `recommended: true`.

<a id="interface-GateTime"></a>

**`GateTime`** · `src/answers.ts:568` · type · ×1 files · ×2 uses

```ts
export type GateTime
```

Summed over gate facts; parallel gates overlap, so not part of the partition.

<a id="interface-GraphCommit"></a>

**`GraphCommit`** · `src/answers.ts:358` · type · ×1 files · ×1 uses

```ts
export type GraphCommit
```

A merged task's commit: git's short hash and its subject line.

<a id="interface-GraphNodeKind"></a>

**`GraphNodeKind`** · `src/answers.ts:351` · type · ×1 files · ×1 uses

```ts
export type GraphNodeKind
```

<a id="interface-GraphStatus"></a>

**`GraphStatus`** · `src/answers.ts:352` · type · ×1 files · ×2 uses

```ts
export type GraphStatus
```

<a id="interface-InputTokens"></a>

**`InputTokens`** · `src/answers.ts:385` · type · ×1 files · ×1 uses

```ts
export type InputTokens
```

Input tokens by kind, as reported; `uncached` is `Usage.input`.

<a id="interface-InsightLane"></a>

**`InsightLane`** · `src/answers.ts:621` · type · ×1 files · ×1 uses

```ts
export type InsightLane
```

One run of a wave on its timeline: ms since the wave began; `endMs` null when its time at work is unknown.

<a id="interface-InsightTask"></a>

**`InsightTask`** · `src/answers.ts:523` · type · ×1 files · ×3 uses

```ts
export type InsightTask
```

A task of the scope that left `pending`. `cost`: its own runs and its scouts', its reviews not counted; `rounds`: 0 without a coder or documenter row.

<a id="interface-MAP_VIEW_ROLES"></a>

**`MAP_VIEW_ROLES`** · `src/answers.ts:836` · constant · ×1 files · ×1 uses

```ts
export const MAP_VIEW_ROLES
```

`orchestrator` stands for the orchestrator and the architect, `coder` for every role launched on a task's paths.

<a id="interface-MapAgentView"></a>

**`MapAgentView`** · `src/answers.ts:843-851` · interface · ×1 files · ×1 uses

```ts
export interface MapAgentView
```

`note` only when the map cannot be read: then `parts` is empty.

<a id="interface-MapPartKind"></a>

**`MapPartKind`** · `src/answers.ts:839` · type · ×1 files · ×1 uses

```ts
export type MapPartKind
```

`always`: in every launch context of the role; `on-demand`: in a launch whose goal or task names the directory.

<a id="interface-MapViewPart"></a>

**`MapViewPart`** · `src/answers.ts:841` · type · ×1 files · ×2 uses

```ts
export type MapViewPart
```

One part as the launch context renders it; `path` the directory of an on-demand part, `""` the root and every always part.

<a id="interface-MapViewRole"></a>

**`MapViewRole`** · `src/answers.ts:837` · type · ×1 files · ×1 uses

```ts
export type MapViewRole
```

<a id="interface-OrchestratorFigures"></a>

**`OrchestratorFigures`** · `src/answers.ts:421-429` · interface · ×1 files · ×1 uses

```ts
export interface OrchestratorFigures
```

<a id="interface-OutputTokens"></a>

**`OutputTokens`** · `src/answers.ts:383` · type · ×1 files · ×1 uses

```ts
export type OutputTokens
```

Output tokens by kind. `reasoning`: as the provider reported it (`usage.reasoning`, 0 when absent); `toolArguments`: estimated; `text`: the rest of `total`, never below 0.

<a id="interface-PLAN_MAP_KEYS"></a>

**`PLAN_MAP_KEYS`** · `src/answers.ts:714` · constant · ×1 files · ×1 uses

```ts
export const PLAN_MAP_KEYS
```

<a id="interface-PlanMap"></a>

**`PlanMap`** · `src/answers.ts:716` · type · ×1 files · ×3 uses

```ts
export type PlanMap
```

A plan's map numbers, summed over its stores' map reports.

<a id="interface-PlanStageFields"></a>

**`PlanStageFields`** · `src/answers.ts:337` · type · ×1 files · ×2 uses

```ts
export type PlanStageFields
```

What a plan's answers carry of its state besides the waves.

<a id="interface-ReviewerFigures"></a>

**`ReviewerFigures`** · `src/answers.ts:430-439` · interface · ×1 files · ×2 uses

```ts
export interface ReviewerFigures
```

<a id="interface-RoleInsight"></a>

**`RoleInsight`** · `src/answers.ts:527-540` · interface · ×1 files · ×2 uses

```ts
export interface RoleInsight
```

One role's rows of the scope. `tokensByKind`: its rows' tokens by kind (`reasoning` is part of `output`); `cost` a separate total.

<a id="interface-RoleSum"></a>

**`RoleSum`** · `src/answers.ts:467-472` · interface · ×1 files · ×1 uses

```ts
export interface RoleSum
```

Rows of one role summed: `figures` summed (`peakContext` the largest), null when no row has figures; `wallMs` and `cost` as `sumKnown`.

<a id="interface-Roles"></a>

**`Roles`** · `src/answers.ts:98` · type · ×1 files · ×1 uses

```ts
export type Roles
```

<a id="interface-RoundTrigger"></a>

**`RoundTrigger`** · `src/answers.ts:380` · type · ×1 files · ×2 uses

```ts
export type RoundTrigger
```

<a id="interface-RuntimePart"></a>

**`RuntimePart`** · `src/answers.ts:566` · type · ×1 files · ×10 uses

```ts
export type RuntimePart
```

<a id="interface-SLOT_NAMES"></a>

**`SLOT_NAMES`** · `src/answers.ts:121` · constant · ×1 files · ×1 uses

```ts
export const SLOT_NAMES
```

<a id="interface-ScoutFigures"></a>

**`ScoutFigures`** · `src/answers.ts:440-443` · interface · ×1 files · ×1 uses

```ts
export interface ScoutFigures
```

<a id="interface-ScoutRow"></a>

**`ScoutRow`** · `src/answers.ts:204` · type · ×1 files · ×1 uses

```ts
export type ScoutRow
```

A scout as a view row: `usage` its own calls (cost in dollars, unrounded; null: unknown), `context` the tokens its session holds now.

<a id="interface-ScoutState"></a>

**`ScoutState`** · `src/answers.ts:119` · type · ×1 files · ×4 uses

```ts
export type ScoutState
```

<a id="interface-SlotName"></a>

**`SlotName`** · `src/answers.ts:122` · type · ×1 files · ×3 uses

```ts
export type SlotName
```

<a id="interface-TierModels"></a>

**`TierModels`** · `src/answers.ts:97` · type · ×1 files · ×1 uses

```ts
export type TierModels
```

<a id="interface-TimeShare"></a>

**`TimeShare`** · `src/answers.ts:552` · type · ×1 files · ×2 uses

```ts
export type TimeShare
```

ms and its share (0..1) of the whole it is part of; share null when that whole is 0.

<a id="interface-ToolUse"></a>

**`ToolUse`** · `src/answers.ts:387` · type · ×1 files · ×2 uses

```ts
export type ToolUse
```

One tool's calls by one agent: `outTokens` their arguments written, `inTokens` their results read, both estimated.

<a id="interface-TreeHeader"></a>

**`TreeHeader`** · `src/answers.ts:751-758` · interface · ×1 files · ×1 uses

```ts
export interface TreeHeader
```

<a id="interface-TreeMark"></a>

**`TreeMark`** · `src/answers.ts:711` · type · ×1 files · ×8 uses

```ts
export type TreeMark
```

<a id="interface-TrendPoint"></a>

**`TrendPoint`** · `src/answers.ts:623` · type · ×1 files · ×1 uses

```ts
export type TrendPoint
```

One landed plan's waves in scope, per done task; every per-task figure is null at 0 done tasks.

<a id="interface-TypeTotal"></a>

**`TypeTotal`** · `src/answers.ts:776` · type · ×1 files · ×1 uses

```ts
export type TypeTotal
```

<a id="interface-UiCheckResult"></a>

**`UiCheckResult`** · `src/answers.ts:52` · type · ×1 files · ×2 uses

```ts
export type UiCheckResult
```

<a id="interface-WaveFlow"></a>

**`WaveFlow`** · `src/answers.ts:474-481` · interface · ×1 files · ×4 uses

```ts
export interface WaveFlow
```

How the wave's time flowed between its tasks and agents.

<a id="interface-WaveParallelism"></a>

**`WaveParallelism`** · `src/answers.ts:592` · type · ×1 files · ×1 uses

```ts
export type WaveParallelism
```

Sum of a wave's rows' known wallMs over its wall time; `coders*` from the table's flow.

<a id="interface-WaveTaskState"></a>

**`WaveTaskState`** · `src/answers.ts:340` · type · ×1 files · ×1 uses

```ts
export type WaveTaskState
```

<a id="interface-BrainstormItem"></a>

**`BrainstormItem`** · `src/answers.ts:13` · type · ×0 files · ×0 uses

```ts
export type BrainstormItem
```

A brainstorm record's item as memory-store stores it: its record's fields beside these.

<a id="interface-ErrorRow"></a>

**`ErrorRow`** · `src/answers.ts:603` · type · ×0 files · ×0 uses

```ts
export type ErrorRow
```

<a id="interface-FeedbackKind"></a>

**`FeedbackKind`** · `src/answers.ts:108` · type · ×0 files · ×0 uses

```ts
export type FeedbackKind
```

<a id="interface-GATE_KINDS"></a>

**`GATE_KINDS`** · `src/answers.ts:544` · constant · ×0 files · ×0 uses

```ts
export const GATE_KINDS
```

<a id="interface-GraphAgent"></a>

**`GraphAgent`** · `src/answers.ts:360` · type · ×0 files · ×0 uses

```ts
export type GraphAgent
```

An agent node's launch (null while none is recorded), first-request cache share and its `contexts.get` handle.

<a id="interface-GraphTokens"></a>

**`GraphTokens`** · `src/answers.ts:354` · type · ×0 files · ×0 uses

```ts
export type GraphTokens
```

`input` the uncached input: the four never overlap.

<a id="interface-PROVIDER_EVENT_KINDS"></a>

**`PROVIDER_EVENT_KINDS`** · `src/answers.ts:546` · constant · ×0 files · ×0 uses

```ts
export const PROVIDER_EVENT_KINDS
```

<a id="interface-ROUND_TRIGGERS"></a>

**`ROUND_TRIGGERS`** · `src/answers.ts:379` · constant · ×0 files · ×0 uses

```ts
export const ROUND_TRIGGERS
```

What opened a task's round.

<a id="interface-TreeCount"></a>

**`TreeCount`** · `src/answers.ts:713` · type · ×0 files · ×0 uses

```ts
export type TreeCount
```

`<done>/<total> tasks` or `<done>/<total> specifications`.

<a id="interface-TreeRowKind"></a>

**`TreeRowKind`** · `src/answers.ts:708` · type · ×0 files · ×0 uses

```ts
export type TreeRowKind
```

<a id="interface-TreeRowType"></a>

**`TreeRowType`** · `src/answers.ts:710` · type · ×0 files · ×0 uses

```ts
export type TreeRowType
```

The type column: an agent's role, or the stage of a row that is no single agent.
