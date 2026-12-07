# map/waves/change-signal — How a change reaches a wave's runner (pokes), which loops consume them, and where a plan store's files live in tests

- [146] Re-verified: every line number of the old fact still holds. A wave has no event bus; its change signal is the poke. pokeWave src/wave-poke.ts:83 writes the marker wavePokePath(id) and starts a runner when none lives; clearPoke :109.
Callers (non-test): pokeTaskWave src/runner.ts:439 (pokeWave :445, called :460); src/core-tasks.ts pokeWaveOf :581, called :651 (tasks.approve), plus :658 (retry), :689 (message); pokeWaveRunner src/core-waves.ts:111 (called :239 :246, src/wave-start.ts:411 :458, src/wave-fixes.ts:143); direct pokeWave: core-waves.ts:261 (waves.cancel, started followers), pokeQueuedAfter src/wave-start.ts:188 (poke :191), src/core-plan.ts:114 and :211, src/contracts.ts:278 (only a building wave), src/feature-orchestrator.ts:39 (only building), src/gates-prove.ts:270 (only a queued wave waiting on that proof), src/planner-runner.ts:67; wave-runner.ts:75 pokes queued followers of a final wave.
Consumers:
- drive src/wave-runner.ts:133: clearPoke :135, step, rewritePlanReport :145, "wait" -> waitForPoke :111 (:147)
- runWave :151: takeLock :152 (def :117); unlockFile(waveLockPath) :167, :179 on the error path
- launchWhileOrchestrating src/wave-build.ts: clearPoke :86, rewritePlanReport :93, loop at :94 waits on wavePokePath while orchestrating
- POLL_MS wave-runner.ts:26 (10 s, FACTORY_WAVE_POLL_MS); HAND_WAIT_MS :29 (10 s); MARKER_POLL_MS src/wave-process.ts:15 (200 ms)
- waveHome src/wave-poke.ts:33: <memoryStoreRoot()>/<plan>/run/waves/<tag>/<id8> when that plan store dir exists, else <factoryHome()>/homes/<tag>/<id8>
(explored at 897cea0f6f8b57d3cc8d70e826e2514ca7f3d078)
- [lrl] Listing cost: lookWave src/wave-views.ts:79; waves.list reads task records once (tasksById :515) and passes {records} to every lookWave (:517); plans.report: tasksById src/feature-report.ts:130 and :205, lookWave :70. sessionSummary src/core-tasks.ts:270 with on-disk cache (summaryCachePath :254); readTimeline :484.
Tests: MEMORY_STORE_ROOT is set per test process (src/test-preload.ts:31). src/fake-memory-store.ts no longer exists and FAKE_STORE_ROOT is referenced nowhere: src/store.ts:6 uses the real memory-store library (memoryStoreRoot :10), so a store dir exists in a test only when the library wrote there or the test made it (src/core-test-kit.ts:622 builds <MEMORY_STORE_ROOT>/<store>/run).
(explored at 897cea0f6f8b57d3cc8d70e826e2514ca7f3d078)
