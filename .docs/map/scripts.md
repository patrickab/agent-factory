# `scripts`

?

## Parent

- [`.`](../module-map.md)

## Contents

| Name                                                              | Description |
| ----------------------------------------------------------------- | --- |
| [`answer-samples.ts`](scripts/answer-samples.ts.md)               | Regenerates src/answer-samples.ts and src/answer-shapes.json from the view fixtures. |
| [`backfill-wave-tables.ts`](scripts/backfill-wave-tables.ts.md)   | One-time backfill of `Kept.table` (contract agent-table): `bun scripts/backfill-wave-tables.ts`, run once by the… |
| [`changed-tests.ts`](scripts/changed-tests.ts.md)                 | The test gate: runs the test files repo-map says a change can affect (or all), one bun test per file, with flaky rerun. |
| [`migrate-repo-settings.ts`](scripts/migrate-repo-settings.ts.md) | One-time move of the per-repository settings out of the core store (contract factory-yaml-settings): `bun… |
| [`tool-sizes.ts`](scripts/tool-sizes.ts.md)                       | Prints a markdown report of each role's factory tool sizes (name+description+parameters chars). |
| [`waves-list-sample.ts`](scripts/waves-list-sample.ts.md)         | Prints one real `waves.list {origin}` answer as JSON over a seeded temp home, for other repos' tests. |

## Imports from

- [`src/`](src.md)
- [`src/actions/`](src/actions.md)
- [`src/agents/`](src/agents.md)
- [`src/base/`](src/base.md)
- [`src/pi/`](src/pi.md)
- [`src/plan/`](src/plan.md)
- [`src/task/`](src/task.md)
- [`src/views/`](src/views.md)
- [`src/wave/`](src/wave.md)
