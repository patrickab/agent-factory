# `README.md`

Concepts, invariants, lifecycles, target sync, factory.yaml keys, install, state layout and thread facts of the factory.

Human-facing overview: terms, invariants, task/wave/plan lifecycles, who decides what, target sync, the supervisor loop, factory.yaml keys including the review preview, install, a state-layout table, role files, the tool server, coder threads and the thread supervisor. Concepts only: mechanism belongs in module headers.

Consumes:
- AGENTS.md
- contract task-gate-env
- contract dependency-checkouts
- contract target-sync
- contract review-preview
- contract thread-supervisor and supervisor-delivery
- contracts thread-agents, thread-coders, thread-live-events
- src/base/run-facts.ts (header)

Provides:
- Reference for state locations (tool-server ports/state files, <home>/supervisors/<session>.json, <home>/threads) and factory.yaml keys
- Task gate runs get FACTORY_BASE and FACTORY_CHANGED; every other gate run gets neither
- review_preview: fields, runs only around a task review touching user_visible, in the reviewer's slot
- Engine rule: with engine {url, token} in agents.yaml every agent (read-only roles, coders, documenters) runs as a t3 thread, else on Pi unchanged
- Coder threads: roles/coder.role.md, harnesses per tier (default pi-bare), runner holding run hooks, tool outbox drained at run end, task log of factory entries only, thread.json; views and cost read via harness-bridge without copies
- Target sync: each branch merges its source; only the target is gated
- Thread supervisor: CLI-only grants.issue/bind/revoke, supervisor kit server, wake line per notice look, digest at head of next answer

Invariants:
- Must stay <= 12288 bytes (enforced by factory.yaml gates); room is made by tightening text

## Directory

- [`.`](../module-map.md)
