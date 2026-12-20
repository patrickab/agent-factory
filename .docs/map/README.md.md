# `README.md`

Concepts, invariants, lifecycles, factory.yaml keys, install, state layout and run facts of the agent factory.

Human-facing overview: terms (task, round, gates, wave, plan, dependency, point, contract, map, scout, card, release, pi-slot, thread), invariants, task/wave/plan lifecycles, who decides what, metrics rules, the supervisor loop, factory.yaml keys, install (including the t3 engine key), a state-layout table (including threads/ and tool-server/), the role files and the factory tool server, and a short Run facts section. Concepts only: mechanism belongs in module headers.

Consumes:
- AGENTS.md
- contract task-gate-env
- contract dependency-checkouts
- contract factory-agent-tools and thread-runs
- src/base/run-facts.ts (header)

Provides:
- Reference for state locations (<home>/tasks, waves, scouts, threads, tool-server, deps, agents, releases, ...)
- Reference for factory.yaml keys
- Task gate runs get FACTORY_BASE and FACTORY_CHANGED; every other gate run gets neither
- Cross-repository dependency concept: (repository, merged commit), read-only at .deps/<repo dir name>
- Engine rule: with engine {url, token} in <home>/agents.yaml the read-only role children (scout, reviewer, orchestrator, architect) run as t3 threads, else on Pi in pi-slot hosts; the factory never starts the engine; coder and documenter stay on Pi
- Role files roles/<role>.role.md: tool list is the read-only guard, handoff schema is the typed result
- Factory tool server: one per machine, on demand, fixed loopback port, each tool call an agent-call child
- Run facts: append only, a failed write never fails the work

Invariants:
- Must stay <= 12288 bytes (enforced by factory.yaml gates); room is made by tightening text

## Directory

- [`.`](../module-map.md)
