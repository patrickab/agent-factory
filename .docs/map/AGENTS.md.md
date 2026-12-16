# `AGENTS.md`

Rules every change keeps: design, safety, formats, simplicity, decision gates, tests, directory/tier layout.

The repo's standing rules, injected into agents' system prompts as the repository rules. Covers two-readers views, safety (rebased+gated commits only, reviewer never edits, exactly-once delivery), determinism, parallel work, published-answer versioning with ANSWER_VERSIONS and one-time scripts, cost, simplicity, DECISION GATE locations, test rules, how to add actions/roles, the src/ area table and the enforced import-tier order (base < pool < agents < task < wave < plan < stats/views/notify < actions < pi/entries; src/area-order.test.ts), and `env bun test <file>`.

Consumes:
- src/area-order.test.ts
- src/answers.ts
- src/agents/agent-roles.ts

Provides:
- The import-direction rule
- Where each directory's code belongs
- Locations of DECISION GATE comments

Invariants:
- Loaded into every agent as REPOSITORY_RULES (AGENTS.md or CLAUDE.md)

## Directory

- [`.`](../module-map.md)
