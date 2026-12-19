# `README.md`

Concepts, invariants, lifecycles, factory.yaml keys, install, state layout and run facts of the agent factory.

Human-facing overview: terms (task, round, gates, wave, plan, dependency, point, contract, map, scout, card, release, pi-slot), invariants every step keeps, task/wave/plan lifecycles, who decides what, metrics rules (null never 0, dollars unrounded, a card's cost in cents), the supervisor loop, factory.yaml key table with the task gate environment, install steps, a table of where state lives, and a short Run facts section (layout and fields are in the header of src/base/run-facts.ts). Concepts only: mechanism belongs in module headers.

Consumes:
- AGENTS.md
- contract task-gate-env (the task gate variables it states)
- contract dependency-checkouts
- src/base/run-facts.ts (header: store layout and fields)

Provides:
- Reference for state locations (<home>/tasks, waves, scouts, deps, agents, decisions, locks, releases, ...)
- Reference for factory.yaml keys
- The rule that task gate runs get FACTORY_BASE and FACTORY_CHANGED while merge_gates, gate proofs, plan-branch gates and landings get neither
- Cross-repository dependency concept: (repository, merged commit), read-only at .deps/<repo dir name>, shared under <home>/deps/<plan name>/, removed once the plan landed
- Multi-repository plan landing: once every specification is merged, builds-on order, failure stops the rest with a notice, no rebase of plan commits
- Run facts: the record kinds, append only, texts stored once per hash, a failed write logged as a tool failure and never failing the work

Invariants:
- Must stay <= 12288 bytes (enforced by factory.yaml gates); room is made by tightening text

## Directory

- [`.`](../module-map.md)
