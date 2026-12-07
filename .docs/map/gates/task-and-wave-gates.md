# map/gates/task-and-wave-gates — Where task_gates/merge_gates run (task merge into wave branch, wave review/merge), slot queues, wave suite failure path, tests

- [rxp] Gates: task merge call site and merge.ts gate loop (line check at e43ab58).
- Task merge in src/ops.ts: `laneGates = task.settings.lane === "fast" ? { gates: [] } : {}` :231; in a wave `gates` = `{gates:[...config.gates,...config.task_gates], baseEnv:true}` :232; mergeTask call :235. Outside a wave laneGates is used, so merge.ts:293 falls back to `config.merge_gates`.
- merge.ts: MergeInput.gates doc :87, baseEnv :90 (sets FACTORY_BASE=onto :351), mergeTask :426. Gate loop :353 (skip computed :350), pool :355 gates queue for a type-check argv else test queue, runGateStep :356; failure returns `gate_failed`.
- Still as at cce544b: config.ts merge_gates defaults to gates; fast lane pipeline.ts runs config.gates after merge (:153); per-round gates :197; gate_failed feedback pipeline.ts:137; feature-plans.ts:131 also calls mergeTask.
(explored at e43ab589acf37fd7498fa6fe29f58d3fd8bca4e2)
- [s5j] Traps around a wave's failed suites and gate queues (rechecked at 6315923; only reviewer-tool/wave-fixes lines differ from before).
- Reviewer-tool lines: add_task file holds: wavesHolding (src/wave-start.ts:483) called at src/pi/reviewer-tool.ts:233; `start_fix` tool name FIX_TOOL :53, registered :397, startReviewerFix call :420 (imports :26-27). REVIEWER_FIX_CAP = 3 at src/wave-fixes.ts:109 (check :118, startReviewerFix :131, refusal :139); wave-review.ts:196 rejects the wave when the cap is used up.
- wave-review.ts: runGateStep call :127, mergeTask call :290, gate_failed case :326.
- Queues: mergeTask merge.ts picks the gates queue for a config.gates type-check argv, else the test pool; wave review loop passes no pool (default test pool, flaky-rerun.ts runGateStep).
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
