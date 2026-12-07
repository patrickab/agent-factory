# map/unsorted/flaky-points-usage — plan-first open points, flaky test causes, outdated doc statements, orchestrator usage storage at cfe8830

- [2qj] Flaky causes: map/tests/flaky-causes; outdated docs: map/unsorted/docs-outdated.
Symbols (verified at 6315923):
- runningScoutOn src/core-scouts.ts:90 (private); startTitle src/feature-scouts.ts:15 (private).
- plannerNoticeItems src/feature-planner.ts:232 (exported, used pi/notifier.ts:20); plannerNotice :237 (private); endedMilestones src/planner.ts:83 (private); plannerDue :95 (exported).
- advanceWavesPlan src/wave-plan.ts:12; advancePlan feature-planner.ts:178.
- ruleOn orchestrator.ts:339; ruleOnBlockedTask wave-build.ts:252; messageTask launch.ts:341; decisionEntries pi/reviewer-tool.ts:114 (private).
- Test: feature-planner.test.ts LANDING_MS = 120_000 at :321.
Orchestrator storage:
- orchestratorHome orchestrator.ts:54: <waveDir>/orchestrator, sessionId "orchestrator"; legacy <waveDir>/advisor when that dir exists (:55-57).
- wave-views.ts: lookWave :82, orchestratorTurns :283, readWaveOrchestrator :306, orchestratorViews :350. scoutUsage scouts.ts:283.
- PI_CACHE_RETENTION per role: role-settings.ts:16-32 (ROLE_SETTINGS[role].cacheRetention; orchestrator long, others short), pi-slot-host-runner.ts:52.
Other line numbers of the earlier version (plan-views turnsUsage, feature-report.ts:69,89) not rechecked.
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
