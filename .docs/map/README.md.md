# `README.md`

Concepts, invariants, lifecycles, target sync, factory.yaml keys, install, state layout and run facts of the factory.

Human-facing overview: terms, invariants, task/wave/plan lifecycles, who decides what, a Target sync section (the chain target → central → wave branch → task, gate first, turn-boundary merges, who is told, main-checkout landing wait, polling limits), metrics rules, the supervisor loop, factory.yaml keys including the review preview, install, a state-layout table, the role files and the factory tool server, and Run facts. Concepts only: mechanism belongs in module headers.

Consumes:
- AGENTS.md
- contract task-gate-env
- contract dependency-checkouts
- contract factory-agent-tools and thread-runs
- contract target-sync
- contract review-preview
- src/base/run-facts.ts (header)

Provides:
- Reference for state locations and factory.yaml keys
- Task gate runs get FACTORY_BASE and FACTORY_CHANGED; every other gate run gets neither
- review_preview: fields, runs only around a task review whose change touches user_visible, in the reviewer's slot with FACTORY_TASK_ID; start/stop guarantees; not_checked record when the preview is not up
- Cross-repository dependency concept: (repository, merged commit), read-only at .deps/<repo dir name>
- Engine rule: with engine {url, token} in <home>/agents.yaml read-only role children run as t3 threads, else on Pi in pi-slot hosts; coder and documenter stay on Pi
- Target sync: each branch merges its source (target → central → wave branch → task); only the target is gated; coders merge at turn boundaries; orchestrator told on non-conflicting affect, coder on conflict or lone task; a plan landing waits on main-checkout collisions; detection is the building wave runners' poll
- Role files roles/<role>.role.md and the factory tool server
- Run facts: append only, a failed write never fails the work

Invariants:
- Must stay <= 12288 bytes (enforced by factory.yaml gates); room is made by tightening text

## Directory

- [`.`](../module-map.md)
