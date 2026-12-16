# `scripts/waves-list-sample.ts`

Prints one real `waves.list {origin}` answer as JSON over a seeded temp home, for other repos' tests.

Points HOME, factory home and memory-store root into a temp dir (set before imports; agent-worktree removed from PATH, FACTORY_* env deleted), seeds a repo, a brainstorm session, an open plan with a building wave (orchestrator + running coder), a landed plan with an ended reviewed wave and kept record, and a task outside a wave via the factory's own write functions and plain Pi-shaped session files, then calls waves.list and prints it. gigachad-bot's panel tests run it.

Consumes:
- src/plan/brainstorm.ts
- src/core.ts
- src/plan/plan-store.ts
- src/plan/plan-state.ts
- src/wave/orchestrator.ts
- src/wave/wave-store.ts
- src/wave/wave-kept.ts
- src/task/tasks.ts

Provides:
- Published sample of waves.list full view (contract waves-list-answer)

Invariants:
- Never touches a real home; imports no test kit (they register bun:test hooks)
- Every fixture git call carries a fixed author/committer identity, so commits work under any HOME

## Directory

- [`scripts/`](../scripts.md)

## Imports

- [`src/core.ts`](../src/core.ts.md)
- [`src/plan/brainstorm.ts`](../src/plan/brainstorm.ts.md)
- [`src/plan/plan-state.ts`](../src/plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](../src/plan/plan-store.ts.md)
- [`src/task/tasks.ts`](../src/task/tasks.ts.md)
- [`src/wave/orchestrator.ts`](../src/wave/orchestrator.ts.md)
- [`src/wave/wave-kept.ts`](../src/wave/wave-kept.ts.md)
- [`src/wave/wave-store.ts`](../src/wave/wave-store.ts.md)
