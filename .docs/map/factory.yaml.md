# `factory.yaml`

This repo's own factory config: install hooks and gates (types, README size cap, repo-map-selected tests).

after_create and after_merge run `bun install --frozen-lockfile`. gates: `bun run types` plus a check that README.md stays under 12288 bytes. task_gates: `bun scripts/changed-tests.ts`, which runs the tests repo-map says the paths in FACTORY_CHANGED can affect. merge_gates: types and `changed-tests.ts --all`. No after_land: the running factory moves only by `bun run promote`.

Consumes:
- scripts/changed-tests.ts
- package.json scripts (types)
- README.md size
- FACTORY_BASE and FACTORY_CHANGED set by the factory for task gate runs (contract task-gate-env)

Provides:
- Gate commands the factory runs on its own repo

Invariants:
- README.md must stay <= 12288 bytes
- end-to-end scenarios (src/scenarios/) run in no gate; only promote runs them

## Directory

- [`.`](../module-map.md)
