# map/map/store-and-delivery — Who owns the repository map (src/repo-map.ts), how it is listed/read/stale-marked and delivered to each role; settings pattern; test fakes

- [mhy] Map delivery: src/context-launcher.ts composes it from the repo-map package. `moduleMapInputs(dir, {named, area?, tip?})` src/context-launcher.ts:407 returns moduleMap (readModuleMap), mapListing, mapFiles (named files whole) and staleArea. MODULE_MAP_PART :110 is used by TASK_FIRST :113 and REVIEWER_SYSTEM :115; MAP_LISTING/STALE_AREA also appear at :204/:217-218 (scout parts). Callers: architect.ts:99 (named: []), launch.ts:139, review.ts:300, scout-runner.ts:41. `mapPart` and `maxMapChars` no longer exist in src (grep empty): the whole-map form is gone.
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
- [te1] Settings pattern: SETTINGS row `{schema, default, scopes}`, e.g. maxRounds src/settings.ts:37, DECISION GATE comment src/settings.ts:17; maxMapChars no longer exists. The old fake-memory-store.ts test-fake claim is dropped: that file is not in the module map.
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
