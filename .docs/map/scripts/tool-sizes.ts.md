# `scripts/tool-sizes.ts`

Prints a markdown report of each role's factory tool sizes (name+description+parameters chars).

Loads the Pi extensions into a stand-in pi (no model) under a temp HOME/agent dir, fires session_start per role with a fake assignment file, measures visible tools, the supervisor's tools and the `factory` tool per role. `brainstorm` excluded. Writes nothing but stdout; removes its scratch dir.

Consumes:
- src/agents/agent-roles.ts (AGENT_ROLES, visibleTools)
- src/pi/agent-values.ts
- src/pi/factory-agent.ts
- src/pi/index.ts
- src/actions/factory-tool.ts

Provides:
- Tool size report on stdout

Invariants:
- env set before factory modules are imported (some read the home at import)

## Directory

- [`scripts/`](../scripts.md)

## Imports

- [`src/actions/factory-tool.ts`](../src/actions/factory-tool.ts.md)
- [`src/agents/agent-roles.ts`](../src/agents/agent-roles.ts.md)
- [`src/pi/agent-values.ts`](../src/pi/agent-values.ts.md)
- [`src/pi/factory-agent.ts`](../src/pi/factory-agent.ts.md)
- [`src/pi/index.ts`](../src/pi/index.ts.md)
