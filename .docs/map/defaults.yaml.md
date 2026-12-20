# `defaults.yaml`

Default model tiers, per-role tiers and empty agents config; repository settings resolve over it.

Maps tiers mini/small/big/huge to models and each role to a tier (coder: [small, big], last is default; reviewer big; orchestrator huge; scout small; architect big). The `agents` section (extensions, readingTools, hiddenTools, prompts, fastPrompts) is all empty here; `<factoryHome>/agents.yaml` replaces each key whole. Paths absolute or "~/". Its comment also documents the agents.yaml-only keys `engine` and `harnesses`.

Provides:
- models: tier -> provider/model id
- roles: role -> tier(s)
- agents: pi extension, tool visibility and prompt fragment configuration

Facts:
- mini is no role's tier: only supervisor scouts and tasks.start tasks name it
- engine and harnesses are never set here: only <factoryHome>/agents.yaml sets them
- read through src/base/settings.ts (agentConfig, resolveSettings, threadHarness)

## Directory

- [`.`](../module-map.md)
