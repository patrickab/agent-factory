# `src/agent-call.ts`

CLI entry that runs one factory agent tool for a t3 thread or bound supervisor thread, by engine session id.
Entry: Per-tool-call child of the t3 tool server

Spawned by the tool server (agents/tool-server-runner.ts) per tool call. It resolves who the session is: a thread record (its tool from the agent tool table, the record becoming the assignment file so agentValue() reads what a Pi agent would), else a supervisor binding (its tool from the supervisor's table), and runs the tool in that caller's workspace.

Consumes:
- agents/tool-server.ts readThreadRecord/threadRecordPath (<factoryHome>/threads/<session>.json), readSupervisorBinding (<factoryHome>/supervisors/<session>.json)
- pi/agent-tools.ts AGENT_TOOLS, SUPERVISOR_AGENT_TOOLS, isToolOfRole
- pi/agent-values.ts ASSIGNMENT_ENV

Provides:
- `bun agent-call.ts <tool> --session <engine session id>`: params JSON on stdin, one {text,isError} JSON line on stdout

Invariants:
- Resolution order: thread record, then supervisor binding, else isError naming the session (exit 0)
- A tool outside the caller's table or its role's tool list answers isError
- ASSIGNMENT_ENV is set only for a thread record; chdir to the record's or binding's workspace happens in this child only

## Directory

- [`src/`](../src.md)

## Imports

- [`src/agents/tool-server.ts`](agents/tool-server.ts.md)
- [`src/base/util.ts`](base/util.ts.md)
- [`src/pi/agent-tools.ts`](pi/agent-tools.ts.md)
- [`src/pi/agent-values.ts`](pi/agent-values.ts.md)
