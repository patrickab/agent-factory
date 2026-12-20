# `src/pi/git-tool.ts`

A read-only `git` tool for scouts, and `gitRefusal`, the shared read-only git command check.

Runs `git <args>` with Bun.spawn and no shell. `gitRefusal` allows only read subcommands: log, show, diff, blame, grep, rev-parse, ls-files, ls-tree, cat-file, status, for-each-ref, ls-remote, plus list-only forms of branch, tag, remote and worktree. Output is capped at 50,000 chars; GIT_OPTIONAL_LOCKS=0 so status does not refresh the index.

Consumes:
- agent-values.ts agentChildEnv
- tool.ts toolText, toolError
- pi-schema

Provides:
- gitRefusal(args)
- registerGitTool(pi)

Invariants:
- Git accepts any unambiguous prefix of a long option, so prefixes of writing options (--output, --open-files-in-pager, --upload-pack, --exec, -O) are refused too
- branch is an allowlist: only listing options (-a, -r, --list, --contains, formatting) pass, so -d/-m/-c and a new branch name are refused
- tag needs --list; remote only bare or -v; worktree only as `worktree list`
- Shell metacharacters in any argument are refused
- read-only-bash.ts reuses gitRefusal for `git` inside bash

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)

## Imported by

- [`src/pi/read-only-bash.ts`](read-only-bash.ts.md)
- [`src/pi/scout-map-write.ts`](scout-map-write.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`gitRefusal`](#interface-gitRefusal) | function | ×1 | ×1 | Why `git &lt;args>` is refused, or null when it is a read-only command. | `src/pi/git-tool.ts:55-66` |
| [`registerGitTool`](#interface-registerGitTool) | function | ×1 | ×1 |  | `src/pi/git-tool.ts:70-88` |

<a id="interface-gitRefusal"></a>

**`gitRefusal`** · `src/pi/git-tool.ts:55-66` · function · ×1 files · ×1 uses

```ts
export function gitRefusal(args: readonly string[]): string | null
```

Why `git <args>` is refused, or null when it is a read-only command.

<a id="interface-registerGitTool"></a>

**`registerGitTool`** · `src/pi/git-tool.ts:70-88` · function · ×1 files · ×1 uses

```ts
export function registerGitTool(pi: ExtensionAPI): void
```
