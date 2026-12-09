# map/map/store-and-delivery — Who owns the repository map (src/repo-map.ts), how it is listed/read/stale-marked and delivered to each role; settings pattern; test fakes

- [ukc] Settings pattern: SETTINGS row `{schema, default, scopes}` (src/settings.ts), e.g. maxRounds :32 default 2 scopes ALL, DECISION GATE comment :16; maxMapChars :54 scopes ["repo"]; defaults via structuredClone(row.default).
Test fakes: src/fake-memory-store.ts keeps a fact as a plain string (no created/retired), but `ls` prints ` · updated <iso>` per memory (:70), from `FakeStore.updated[path]` (:22), set to now by add/update (:90), default 2000-01-01T00:00:00Z. Tests: src/repo-map.test.ts, planner.test.ts, architect.test.ts, contracts.test.ts, launch.test.ts, orchestrator.test.ts, review.test.ts, scenario-kit.ts.
(explored at a145b66e98b77ad36d56fb08080bd5c4c8053132)
(explored at a145b66e98b77ad36d56fb08080bd5c4c8053132)
