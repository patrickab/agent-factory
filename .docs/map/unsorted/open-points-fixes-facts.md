# map/unsorted/open-points-fixes-facts — Recorded flaky data, test-kit FAKE_* knobs, wall-clock waits of wait/planner tests, milestone cause readers, notice home, scout readers, wave-runner throw path (a4c94e1)

- [eyn] FLAKY RECORDS (a4c94e1 data, stored not in code, not re-checked): wave.jsonl gate events listed flaky files: src/core-waves.test.ts, src/scenarios-wave.test.ts, src/planner.test.ts, src/core-wait.test.ts; plus feature-planner.test.ts "a merged wave's runner declares the next entry..." timed out 60s also on base.
FAKE KNOBS (re-verified at cce544b; src/core-test-kit.ts FAKE_PI script, doc :33-64): FAKE_PI_EXIT :72, FAKE_PI_LOG :77, FAKE_PI_SCRIPT :205, FAKE_PI_GATE :168/:261, FAKE_PI_HOLD :198, FAKE_PI_START_END :198, FAKE_RATE_LIMIT :112, FAKE_SCOUT :122, FAKE_PLAN :140, FAKE_ARCHITECT :146/:154, FAKE_REVIEW_GATE :168, FAKE_REVIEW_SLEEP :170, FAKE_REVIEW_WRITE :173, FAKE_VERDICT_<key> :174, FAKE_ORCHESTRATION :179, FAKE_RUNNER_END :409 (line numbers not re-checked since).
WAITS (cce544b): core-wait.ts WAIT_POLL_MS=500 :17 (core-scouts.ts:28 has its own 200). wave-runner.ts POLL_MS :26, HAND_WAIT_MS :29, STAGE_POLL_MS :32; MARKER_POLL_MS wave-process.ts:15 (not re-checked).
MILESTONE CAUSE: planner-runner.ts:31 `cause.kind === "milestone"` => rewriteStaleMap (not re-checked).
NOTICE: `notice` function src/cards.ts:330 (builds a Notice); Notice type imported type-only from notify.ts at cards.ts:11.
SCOUTS: scouts.ts readScout :232, scoutView :258, runningScouts :293 (not re-checked).
WAVE-RUNNER: step throw logged `step: ...` wave-runner.ts:140; wave-build.ts:40 wavePlanDocument failure => blocked/infra (not re-checked).
(explored at cce544b; only the cards.ts notice lines re-verified at cd9c0b4)
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
