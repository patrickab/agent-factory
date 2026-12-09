# map/agents/launch-records — Per agent kind: launch function, how tier/model/thinking is resolved, what is persisted, which views re-derive tier (a55a8a3)

- [6he] VIEWS READ THE RECORDED LAUNCH at cce544b; no view re-derives tier from settings. AgentRow.agent: AgentLaunch|null wave-views.ts:47 -> TreeRow.tier = agent.agent?.tier view-rows.ts:186; widget session-widget.ts:412,:436.
- coder rows: wave-views.ts:223 `task.agents?.coder`; task reviewer outside wave :412 `task.agents?.reviewer`
- wave reviewer: :204 latestPass?.agent (null before first review)
- orchestrator: last `orchestrator_launch` event wave-views.ts:308-309, OrchestratorView.agent :333 -> task-detail.ts launchFacts :91, printed :99
- scouts: wave-views.ts:242 `agent: view.agent`
- planner: plan-views.ts:95 last `launch` event, PlannerView.agent :25; architect :146, ArchitectView.agent :43,:157
- plans.report: feature-report.ts:51 scouts agent, :80 orchestrator launches, :91 reviewer launches from review.agent, :155 launchesOf planner/architect (distinct launches)
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
- [zeg] LAUNCH RECORDS (re-checked at cd9c0b4; the planner role no longer exists). TYPE `AgentLaunch` src/state.ts:52 {tier, model "provider/id", thinking|null}; `TaskAgents` state.ts:61-63 {coder, reviewer}; StartPayload.agents state.ts:70; parseStartPayload state.ts:493.
WRITERS: task launch launch.ts:221-223 (coderTier = taskCoderTier outside a wave, else roleTier; reviewerTier roleTier :222), startCommand launch.ts:52-53, recorded ops.ts:325-331 (parseStartPayload). ORCHESTRATOR orchestratorAgent orchestrator.ts:226-228 (roleTier), TURN_THINKING :214, launch at :247-249 -> wave event `orchestrator_launch`. WAVE REVIEWER review-each.ts (roleTier reviewer; agent on review events). ARCHITECT architect.ts:126-129 (roleTier architect) -> architect log `launch` event (type architect.ts:34). SCOUT scoutAgent core-scouts.ts:67 -> declaration.agent, type scouts.ts:62.
CONSUMERS: Assignment.agent: AgentLaunch (pi-slot-host.ts:23); host applies pi-slot-host-runner.ts:151-152 (set_model; set_thinking_level only if thinking !== null). Coder runner.ts:201 (launch.agents.coder); task reviewer ops.ts:209; role children review.ts:162,:180,:433 (abortedRun :419); scout-runner via declaration.agent.
PER ROUND: no per-round entry; core-tasks.ts:312 derives rounds from task.agents (TaskRound :129-131 coder, reviewer|null).
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
- [032] TESTS/FIXTURES building AgentLaunch (re-checked at cd9c0b4): src/view-fixtures.ts:36 task coder big anthropic/opus; :116 reviewer big openai/gpt; :163 small a/b; :183 big test/big; :219 ArchitectView big test/big (thinking null). core-test-kit.ts:565 TASK_AGENTS. Other test users not rechecked.
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
