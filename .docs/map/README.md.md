# `README.md`

Concepts, invariants, lifecycles, target sync, factory.yaml keys, install, state layout and thread facts of the factory.

Human-facing overview: terms, invariants, task/wave/plan lifecycles, who decides what, target sync, the supervisor loop, factory.yaml keys including the review preview and the repo `settings` section, install, a state-layout table, role files, the tool server, coder threads and the thread supervisor. Concepts only: mechanism belongs in module headers.

Consumes:
- AGENTS.md
- contract task-gate-env
- contract dependency-checkouts
- contract target-sync
- contract review-preview
- contract thread-supervisor and supervisor-delivery
- contracts thread-agents, thread-coders, thread-live-events
- contract factory-yaml-settings
- src/base/run-facts.ts (header)

Provides:
- Reference for state locations (tool-server ports/state files, <home>/supervisors/<session>.json, <home>/threads, <home>/repos registration files) and factory.yaml keys
- factory.yaml is read from a target-branch commit, its `settings` section from the default branch's tip; settings sit under the waves.start/tasks.start overrides
- Task gate runs get FACTORY_BASE and FACTORY_CHANGED; every other gate run gets neither
- review_preview: fields, runs only around a task review touching user_visible, in the reviewer's slot
- Engine rule: engine {url, token} in agents.yaml serves the tool server and supervisor threads; only with agents: true do agents run as t3 threads, else (or unreachable) on Pi
- Places: new threads also layer ~/.config/agents/place.md and the repo's committed .agents/place.md
- Coder threads (engine.agents true): roles/coder.role.md, harnesses per tier (default pi-bare), runner holding run hooks, tool outbox drained at run end, task log of factory entries only, thread.json; views and cost read via harness-bridge
- Target sync: each branch merges its source; only the target is gated
- Thread supervisor: CLI-only grants.issue/bind/revoke, supervisor kit server, wake line per notice look, digest at head of next answer

Invariants:
- Must stay <= 12288 bytes (enforced by factory.yaml gates); room is made by tightening text

## Directory

- [`.`](../module-map.md)
