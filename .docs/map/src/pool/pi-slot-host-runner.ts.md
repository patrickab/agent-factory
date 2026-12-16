# `src/pool/pi-slot-host-runner.ts`

Process hosting one warm `pi --mode rpc` per pi-slot, serving one assignment at a time over host.sock.

Runner entry started by `startAgent` (`bun pi-slot-host-runner.ts <slot dir> <host lock>`). Spawns pi in rpc mode in the slot folder, applies each assignment (writes assignment.json, switches session, sets model and thinking), forwards pi events to the one connected caller and reports run ends (settled/failed/cancelled/lost). Exits on SIGTERM, 30 min without a connection, or when pi exits: pi first, then socket/files, then the lock.

Consumes:
- Caller protocol types, hostPaths, codeStamp from pi-slot-host.ts
- pi rpc stdout/stdin JSON lines
- agent values and ASSIGNMENT_ENV from pi/agent-values.ts
- session file lookup/move (agents/agent-runs.ts, base/session-move.ts)
- extensionArgs, CACHE_RETENTION, AGENT_ROLE_ENV from agents/agent-roles.ts

Provides:
- host.sock server speaking CallerLine/HostLine JSON lines
- host.json {pid, stamp} once listening
- assignment.json for the pi extensions

Invariants:
- A second connection gets `busy` and is closed; one assignment at a time
- Caller steps run strictly in order (assign before messages, close last)
- A connection that drops is treated as close: aborts the run, waits FACTORY_PI_SETTLE_MS (30 s), stops the host if pi does not settle
- A step error closes the assignment before the caller hears of it, so its next connection is not busy
- Agent values are stripped from pi's env and reach extensions only through the assignment file
- Stop order: SIGTERM pi (SIGKILL after 3 s), then remove socket/host.json/assignment.json, then unlock

State:
- Module-level run flags (isBusy/isRunning/isAborted/failure/handled), the single connection, idle timer, pending request map

Facts:
- A prompt sent while a run is busy or active goes as a followUp
- A run ends only when no prompt is pending and no agent run is active

## Directory

- [`src/pool/`](../pool.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/session-move.ts`](../base/session-move.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/pool/pi-slot-host.ts`](pi-slot-host.ts.md)
