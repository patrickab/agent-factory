# map/unsorted/flaky-points-usage — plan-first open points, flaky test causes, outdated doc statements, orchestrator usage storage at cfe8830

- [973] Flaky causes: map/tests/flaky-causes; outdated docs: map/unsorted/docs-outdated.
Symbols (verified at cd9c0b4):
- runningScoutOn src/core-scouts.ts:90 (private); startTitle src/feature-scouts.ts:15 (private).
- Planner is gone: no src/planner.ts, feature-planner.ts, plannerNoticeItems, plannerDue, advancePlan, LANDING_MS. src/wave-plan.ts exports only landFinishedPlan :21, wavePlanDocument :85, rewritePlanReport :96.
- ruleOn orchestrator.ts:329; ruleOnBlockedTask wave-build.ts:235 (private); messageTask launch.ts:340; decisionEntries pi/reviewer-tool.ts:99 (private).
Orchestrator storage:
- orchestratorHome orchestrator.ts:52: <waveDir>/orchestrator, sessionId "orchestrator"; no legacy advisor dir fallback.
- wave-views.ts: lookWave :82, orchestratorTurns :282 (private), readWaveOrchestrator :305 (private), orchestratorViews :349. scoutUsage scouts.ts:283.
- PI_CACHE_RETENTION per role: role-settings.ts:16-30 (ROLE_SETTINGS[role].cacheRetention; orchestrator long, others short), set at role-settings.ts:67 and pi-slot-host-runner.ts:52.
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
