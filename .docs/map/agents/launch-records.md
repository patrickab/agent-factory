# map/agents/launch-records — Per agent kind: launch function, how tier/model/thinking is resolved, what is persisted, which views re-derive tier (a55a8a3)

- [fhs] LAUNCH RECORDS at cce544b. SHARED TYPE `AgentLaunch` src/state.ts:52 {tier, model "provider/id", thinking: ThinkingLevel|null (null = no level set)}; `TaskAgents` state.ts:61-63 {coder, reviewer}; StartPayload carries `agents` (state.ts:70), parseStartPayload state.ts:491.
WRITERS: task launch launch.ts:220-224 (coderTier = taskCoderTier outside a wave, roleTier(resolved,"coder",input.tier) in a wave; reviewerTier roleTier reviewer; coder thinking = input.thinking ?? null, reviewer null), sent by startCommand launch.ts:53, recorded by ops.ts:351-353 (task.agents = payload.agents). ORCHESTRATOR orchestratorAgent orchestrator.ts:235-237 (roleTier orchestrator, thinking from TURN_THINKING at :257) -> wave event `orchestrator_launch` orchestrator.ts:258. WAVE REVIEWER review-each.ts:92 roleTier reviewer, agent on review/task_review wave events. PLANNER planner.ts:210-211 thinking "high" -> planner log `launch` event (type planner.ts:44). ARCHITECT architect.ts:115-116 thinking "medium" -> architect log `launch` (architect.ts:35, appended :124). SCOUT scoutAgent core-scouts.ts:68-72 (supervisor tier else roleTier scout) -> declaration.agent core-scouts.ts:140, type scouts.ts:62.
CONSUMERS: every pi launch is an `Assignment` with `agent: AgentLaunch`; the pi-slot host applies it: pi-slot-host-runner.ts:147-150 (set_model from "provider/id", set_thinking_level only if thinking !== null). Coder: runner.ts:201-207 (launch.agents.coder -> assignment.agent; throws if missing); task reviewer ops.ts:209 (task.agents.reviewer); role children review.ts:160,:178,:302 (assignment agent), abortedRun :383; scout-runner.ts:84 (declaration.agent); reviewedCommand review-each.ts:197 (review.agent.model). No `--thinking` argv any more (only a comment state.ts:56). scripts/migrate-agent-launches.ts no longer exists.
PER ROUND: no per-round launch entry; taskLook core-tasks.ts:298 derives TaskView.rounds (TaskRound core-tasks.ts:121-126 {coder, reviewer|null}) from task.agents.
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
- [6he] VIEWS READ THE RECORDED LAUNCH at cce544b; no view re-derives tier from settings. AgentRow.agent: AgentLaunch|null wave-views.ts:47 -> TreeRow.tier = agent.agent?.tier view-rows.ts:186; widget session-widget.ts:412,:436.
- coder rows: wave-views.ts:223 `task.agents?.coder`; task reviewer outside wave :412 `task.agents?.reviewer`
- wave reviewer: :204 latestPass?.agent (null before first review)
- orchestrator: last `orchestrator_launch` event wave-views.ts:308-309, OrchestratorView.agent :333 -> task-detail.ts launchFacts :91, printed :99
- scouts: wave-views.ts:242 `agent: view.agent`
- planner: plan-views.ts:95 last `launch` event, PlannerView.agent :25; architect :146, ArchitectView.agent :43,:157
- plans.report: feature-report.ts:51 scouts agent, :80 orchestrator launches, :91 reviewer launches from review.agent, :155 launchesOf planner/architect (distinct launches)
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
- [3pz] TESTS/FIXTURES building AgentLaunch (only partly rechecked at cce544b): src/view-fixtures.ts:35 task agents coder big anthropic/opus thinking null, reviewer huge openai/gpt. Other users listed earlier (view-rows.test, wave-views.test "answers each agent's recorded launch", feature-report.test, core-tasks.test, architect/planner/review/scout tests) were not rechecked; grep `thinking:` in src/*.test.ts for current lines.
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
