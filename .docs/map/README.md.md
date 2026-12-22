# `README.md`

Concepts, invariants, lifecycles, workspaces, factory.yaml keys, install, state layout and thread facts.

Human-facing overview: terms, invariants, task/wave/plan lifecycles, who decides what, target sync, the workspaces of outside agents, the supervisor loop, factory.yaml keys including the review preview and the repo `settings` section, install, a state-layout table, role files, the tool server, coder threads and the thread supervisor. Concepts only: mechanism belongs in module headers.

Consumes:
- AGENTS.md
- contract workspaces
- contract task-gate-env
- contract dependency-checkouts
- contract target-sync
- contract review-preview
- contract thread-supervisor and supervisor-delivery
- contracts thread-agents, thread-coders, thread-live-events
- contract factory-yaml-settings
- src/base/run-facts.ts (header)

Provides:
- Workspace concept: open, sync at turn boundaries, land (committer on the scout tier), review, release, idle expiry by workspaceIdleDays (repo setting, default 7), tasks.wait {workspaces}, board row
- Reference for state locations (<home>/workspaces, tool-server state, <home>/supervisors/<session>.json, <home>/threads, <home>/repos) and factory.yaml keys
- factory.yaml is read from a target-branch commit, its `settings` section from the default branch's tip; settings sit under the waves.start/tasks.start overrides
- Task gate runs get FACTORY_BASE and FACTORY_CHANGED (a file of the changed paths, both or neither); every other gate run gets neither
- review_preview keys: start, stop (argv), user_visible (globs), ready_timeout_s (default 300)
- Engine rule: engine {url, token} in agents.yaml serves the tool server and supervisor threads; only with agents: true do agents run as t3 threads, else Pi
- Coder threads (engine.agents true) and the thread supervisor (CLI-only grants.issue/bind/revoke, supervisor kit server)

Invariants:
- Must stay <= 12288 bytes (enforced by factory.yaml gates); room is made by tightening text

## Directory

- [`.`](../module-map.md)
