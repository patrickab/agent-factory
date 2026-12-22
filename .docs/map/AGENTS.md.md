# `AGENTS.md`

Rules every change keeps: design, safety, formats, simplicity, decision gates, tests, directory/tier layout.

The repo's standing rules, injected into agents' system prompts as the repository rules. Covers two-readers views, safety, determinism, parallel work, published-answer versioning with ANSWER_VERSIONS and one-time scripts, cost, simplicity, DECISION GATE locations (including the committer and the workspace reviewer), test rules, how to add actions/roles, the src/ area table (with src/workspace/) and the enforced import-tier order (base < pool < agents < task < wave < plan < workspace < stats/views/notify < actions < pi/entries; src/area-order.test.ts), and `env bun test <file>`.

Consumes:
- src/area-order.test.ts
- src/answers.ts
- src/agents/agent-roles.ts

Provides:
- The import-direction rule
- Where each directory's code belongs, src/workspace/ included, and its runner entries
- Locations of DECISION GATE comments, the committer's scout tier and the workspace reviewer's tier among them

Invariants:
- Loaded into every agent as REPOSITORY_RULES (AGENTS.md or CLAUDE.md)
- The tier line matches AREA_TIERS in src/area-order.test.ts

## Directory

- [`.`](../module-map.md)
