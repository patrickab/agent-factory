# map/waves/change-signal — How a change reaches a wave's runner (pokes), which loops consume them, and where a plan store's files live in tests

- [r3b] Listing cost: lookWave src/wave-views.ts:82; waves.list reads task records once (`tasksById()` :514 into `read`) and passes it to every lookWave (:516); plans.report: waveReport src/feature-report.ts:71 calls lookWave(.., all, {records}) :72; tasksById there :170 and :249 (tasksById defined src/tasks.ts:124). sessionSummary src/core-tasks.ts:275 with on-disk cache (summaryCachePath :259); readTimeline :490.
Tests: MEMORY_STORE_ROOT is set per test process (src/test-preload.ts:31) and re-set per case in many tests (e.g. core-waves.test.ts:30). src/store.ts memoryStoreRoot :10 (MEMORY_STORE_ROOT, else default). (core-test-kit.ts:622 claim no longer found: it has no memoryStoreRoot use.)
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
