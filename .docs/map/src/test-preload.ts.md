# `src/test-preload.ts`

Test preload: fake systemd-run on PATH, private agent dir and memory-store root, 30 s timeout, no role env.

Loaded before every test file via bunfig.toml. Deletes factory role env vars (FACTORY_ORCHESTRATOR_*, ARCHITECT, REVIEW, SCOUT, TASK, CODER_EXTENSIONS, PI_SLOT_ASSIGNMENT), sets default test timeout 30 s, puts a temp-bin `systemd-run` that just execs its command first on PATH, and sets PI_CODING_AGENT_DIR and MEMORY_STORE_ROOT to temp dirs removed at exit, so a test never touches the real factory's tasks or stores.

Consumes:
- bunfig.toml preload
- bun:test setDefaultTimeout

Provides:
- Sandboxed environment for every test

Invariants:
- Not tier-checked (AGENTS.md); tests needing a role set its env themselves

## Directory

- [`src/`](../src.md)
