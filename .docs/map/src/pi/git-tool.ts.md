# `src/pi/git-tool.ts`

The read-only `git` tool of the agent tool table, and `gitRefusal`, the shared read-only git command check.

Runs `git <args>` with Bun.spawn in the call's cwd and no shell, as a Pi-free agent tool definition served on Pi and to t3 threads. `gitRefusal` allows only read subcommands: log, show, diff, blame, grep, rev-parse, ls-files, ls-tree, cat-file, status, for-each-ref, ls-remote, plus list-only forms of branch, tag, remote and worktree. GIT_OPTIONAL_LOCKS=0 so status does not refresh the index.

Consumes:
- agent-values.ts agentChildEnv
- agent-tools.ts AgentTool types (type-only)
- pi-schema

Provides:
- GIT_TOOL (agent tool definition)
- gitRefusal(args)
- limitedOutput(output): output capped at 50,000 chars, `(no output)` when empty; also used by the read-only bash tool

Invariants:
- Git accepts any unambiguous prefix of a long option, so prefixes of writing options (--output, --open-files-in-pager, --upload-pack, --exec, -O) are refused too
- branch is an allowlist: only listing options (-a, -r, --list, --contains, formatting) pass, so -d/-m/-c and a new branch name are refused
- tag needs --list; remote only bare or -v; worktree only as `worktree list`
- Shell metacharacters in any argument are refused
- read-only-bash.ts reuses gitRefusal for `git` inside bash

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/read-only-bash.ts`](read-only-bash.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`GIT_TOOL`](#interface-GIT_TOOL) | constant | ×1 | ×1 |  | `src/pi/git-tool.ts:77-92` |
| [`gitRefusal`](#interface-gitRefusal) | function | ×1 | ×1 | Why `git &lt;args>` is refused, or null when it is a read-only command. | `src/pi/git-tool.ts:55-66` |
| [`limitedOutput`](#interface-limitedOutput) | function | ×1 | ×1 | A command's output for the model: `(no output)` when empty, cut at `MAX_OUTPUT_CHARACTERS`. | `src/pi/git-tool.ts:69-73` |

<a id="interface-GIT_TOOL"></a>

**`GIT_TOOL`** · `src/pi/git-tool.ts:77-92` · constant · ×1 files · ×1 uses

```ts
export const GIT_TOOL: AgentTool
```

<a id="interface-gitRefusal"></a>

**`gitRefusal`** · `src/pi/git-tool.ts:55-66` · function · ×1 files · ×1 uses

```ts
export function gitRefusal(args: readonly string[]): string | null
```

Why `git <args>` is refused, or null when it is a read-only command.

<a id="interface-limitedOutput"></a>

**`limitedOutput`** · `src/pi/git-tool.ts:69-73` · function · ×1 files · ×1 uses

```ts
export function limitedOutput(output: string): string
```

A command's output for the model: `(no output)` when empty, cut at `MAX_OUTPUT_CHARACTERS`.
