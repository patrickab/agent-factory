# map/waves/change-signal — How a change reaches a wave's runner (pokes), which loops consume them, and where a plan store's files live in tests

- [acf] A wave has no event bus; its change signal is the poke. pokeWave src/wave-poke.ts:83 writes the marker and starts a runner when none lives; clearPoke :109. waveHome :34: <memoryStoreRoot()>/<plan>/run/waves/<tag>/<id8> when that plan store dir exists, else <factoryHome()>/homes/<tag>/<id8>.
Callers (non-test): pokeTaskWave src/runner.ts:454 (pokeWave :460); core-tasks pokeWaveOf :587 (pokeWave :588), called :673, :680, :711; pokeWaveRunner src/core-waves.ts:111 (pokeWave :113; used also core-waves :239, :246, and src/wave-fixes.ts); direct: core-waves.ts:261, core-plan.ts:114 and :211, contracts.ts:278, feature-orchestrator.ts:39, gates-prove.ts:270, planner-runner.ts:67, wave-start.ts:191.
Consumers: drive src/wave-runner.ts:133 (clearPoke :135); launchWhileOrchestrating src/wave-build.ts:84 (clearPoke :86); POLL_MS src/wave-runner.ts:26 (env FACTORY_WAVE_POLL_MS, default 10s); MARKER_POLL_MS src/wave-process.ts:15 (200).
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
