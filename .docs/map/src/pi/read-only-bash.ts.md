# `src/pi/read-only-bash.ts`

Read-only guard for `bash` in non-writing roles: refuses commands that write, before they run.

`bashRefusal(command)` checks every simple command of a line (split on `&&`, `;`, pipes, `$(...)`, backticks; looks through wrappers like env/timeout/xargs/bash -c and shell keywords) and refuses output redirection to files, file-writing commands, sudo, tee to a file, in-place sed/perl, package installs, `find -delete/-exec` writers and non-read-only git (via `gitRefusal`). `guardReadOnlyBash` blocks such `bash` tool calls via the `tool_call` hook with a reason.

Consumes:
- git-tool.ts gitRefusal
- pi ExtensionAPI tool_call hook

Provides:
- bashRefusal(command)
- guardReadOnlyBash(pi)

Invariants:
- A guard against a slip, not a sandbox: an odd read-only command may be refused; the worktree check after a reviewer's or orchestrator's run is what holds the rule
- Reads, searches, tests and type checks pass (they may write caches)

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/pi/git-tool.ts`](git-tool.ts.md)

## Imported by

- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/scout-map-write.ts`](scout-map-write.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`guardReadOnlyBash`](#interface-guardReadOnlyBash) | function | ×2 | ×2 | Refuses a `bash` call whose command writes, before it runs. | `src/pi/read-only-bash.ts:117-124` |
| [`bashRefusal`](#interface-bashRefusal) | function | ×0 | ×0 | Why `command` is refused for a read-only role, or null when it only reads or checks. | `src/pi/read-only-bash.ts:43-53` |

<a id="interface-guardReadOnlyBash"></a>

**`guardReadOnlyBash`** · `src/pi/read-only-bash.ts:117-124` · function · ×2 files · ×2 uses

```ts
export function guardReadOnlyBash(pi: ExtensionAPI): void
```

Refuses a `bash` call whose command writes, before it runs.

<a id="interface-bashRefusal"></a>

**`bashRefusal`** · `src/pi/read-only-bash.ts:43-53` · function · ×0 files · ×0 uses

```ts
export function bashRefusal(command: string): string | null
```

Why `command` is refused for a read-only role, or null when it only reads or checks.
