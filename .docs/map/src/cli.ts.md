# `src/cli.ts`

`factory` CLI: parses args, calls callAction, prints agent text or JSON; also --tool, --call, --view, --tool-spec, slot.

Entry point of every core action on the command line. Plain mode prints the action's agent text (or full JSON with --json / no view). `--tool` answers as the Pi factory tool (callFactoryTool; role from FACTORY_AGENT_ROLE, default supervisor; orchestrator wave from ORCHESTRATOR_WAVE_ENV) as one JSON doc; `--call` is callAction for the plugin (`{result}` or `{error:{code,message,detail}}`); `--view` renders {params,result} to {card,text}; `--tool-spec` gives the tool's description and schema for the role; `factory slot -- cmd` runs in a test slot (exit 127 on start failure); `actions`, `--help`, `--core-path`. Exit 0, 1, or 2 for `invalid`; FactoryError goes to stderr. SIGINT aborts via signal (tasks.wait).

Consumes:
- ACTIONS, callAction from src/core.ts
- actionView, callFactoryTool, offeredActions etc. from src/actions/factory-tool.ts
- agentError, factoryToolError from src/views/agent-view.ts
- runInSlot from src/pool/test-slots.ts
- AGENT_ROLE_ENV
- ORCHESTRATOR_WAVE_ENV
- PI_SESSION_ID env

Provides:
- `factory` binary (package.json bin)
- The CLI child the Pi plugin calls (--call/--tool/--view/--tool-spec)

Invariants:
- Only parses and prints: no logic beyond callAction
- The plugin imports no core module and reaches the core only through this CLI

## Directory

- [`src/`](../src.md)

## Imports

- [`src/actions/action.ts`](actions/action.ts.md)
- [`src/actions/factory-tool.ts`](actions/factory-tool.ts.md)
- [`src/agents/agent-roles.ts`](agents/agent-roles.ts.md)
- [`src/base/util.ts`](base/util.ts.md)
- [`src/core.ts`](core.ts.md)
- [`src/pool/test-slots.ts`](pool/test-slots.ts.md)
- [`src/views/agent-view.ts`](views/agent-view.ts.md)
- [`src/wave/orchestrator.ts`](wave/orchestrator.ts.md)
