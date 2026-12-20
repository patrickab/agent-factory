# `src/pi/read-only-bash.ts`

Read-only guard for `bash` in non-writing roles, and the read-only `bash` tool t3 threads get instead of a built-in.

`bashRefusal(command)` checks every simple command of a line (split on `&&`, `;`, pipes, `$(...)`, backticks; looks through wrappers like env/timeout/xargs/bash -c and shell keywords) and refuses output redirection to files, file-writing commands, sudo, tee to a file, in-place sed/perl, package installs, `find -delete/-exec` writers and non-read-only git (via `gitRefusal`). On Pi `guardReadOnlyBash` blocks such calls of Pi's own `bash` via the `tool_call` hook; a thread of a read-only role has no built-in bash and gets `READ_ONLY_BASH_TOOL`, which runs the same check, then `bash -c` in the call's cwd.

Consumes:
- git-tool.ts gitRefusal, limitedOutput
- agent-values.ts agentChildEnv
- agent-tools.ts AgentTool types (type-only)
- pi ExtensionAPI tool_call hook

Provides:
- bashRefusal(command)
- guardReadOnlyBash(pi)
- READ_ONLY_BASH_TOOL (agent tool definition named bash)

Invariants:
- A guard against a slip, not a sandbox: an odd read-only command may be refused; the worktree check after a reviewer's or orchestrator's run is what holds the rule
- Reads, searches, tests and type checks pass (they may write caches)
- The bash tool's output is stdout then stderr, capped at 50,000 chars; a non-zero exit is an isError result naming the exit code

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/git-tool.ts`](git-tool.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/scout-map-write.ts`](scout-map-write.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`guardReadOnlyBash`](#interface-guardReadOnlyBash) | function | ×2 | ×2 | Refuses a `bash` call whose command writes, before it runs. | `src/pi/read-only-bash.ts:122-129` |
| [`READ_ONLY_BASH_TOOL`](#interface-READ_ONLY_BASH_TOOL) | constant | ×1 | ×1 |  | `src/pi/read-only-bash.ts:136-151` |
| [`bashRefusal`](#interface-bashRefusal) | function | ×0 | ×0 | Why `command` is refused for a read-only role, or null when it only reads or checks. | `src/pi/read-only-bash.ts:48-58` |

<a id="interface-guardReadOnlyBash"></a>

**`guardReadOnlyBash`** · `src/pi/read-only-bash.ts:122-129` · function · ×2 files · ×2 uses

```ts
export function guardReadOnlyBash(pi: ExtensionAPI): void
```

Refuses a `bash` call whose command writes, before it runs.

<a id="interface-READ_ONLY_BASH_TOOL"></a>

**`READ_ONLY_BASH_TOOL`** · `src/pi/read-only-bash.ts:136-151` · constant · ×1 files · ×1 uses

```ts
export const READ_ONLY_BASH_TOOL: AgentTool
```

<a id="interface-bashRefusal"></a>

**`bashRefusal`** · `src/pi/read-only-bash.ts:48-58` · function · ×0 files · ×0 uses

```ts
export function bashRefusal(command: string): string | null
```

Why `command` is refused for a read-only role, or null when it only reads or checks.
