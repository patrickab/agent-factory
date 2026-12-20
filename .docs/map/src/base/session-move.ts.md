# `src/base/session-move.ts`

Keeps a pi session's cwd stable via a symlink folder repointed at the current pi-slot, rewriting stale paths.

A pi session works in `<dir>/<id>.cwd`, a symlink beside its session file pointed at the pi-slot it runs in; Pi keeps the header cwd unresolved so a session resumed in another slot keeps its prompt (and the provider's prompt cache). `moveSession` repoints the symlink atomically and rewrites the session file only where it names a stale slot dir or old header cwd, matching paths only at boundaries.

Consumes:
- util.ts ifMissing, writeAtomic
- a session file whose first line is JSON with `cwd`

Provides:
- sessionFolder, lastSlotDir, rewriteSessionPaths, moveSession

Invariants:
- A path matches only at a boundary (also right after a JSON escape like \n): /w/slot-1 never matches inside /w/slot-10 or /a/w/slot-1
- The symlink is replaced via a staged link + rename
- Session file rewrite is atomic and only when content changes

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](../pool/pi-slot-host-runner.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`lastSlotDir`](#interface-lastSlotDir) | constant | ×2 | ×3 | The slot folder the session ran in last, null before its first run. | `src/base/session-move.ts:17` |
| [`moveSession`](#interface-moveSession) | function | ×2 | ×2 | Points the session's folder at `slotDir`. Its file (null before its first run) is rewritten, atomically, only where it… | `src/base/session-move.ts:29-40` |
| [`sessionFolder`](#interface-sessionFolder) | constant | ×2 | ×3 | The folder the session works in: its header's cwd. | `src/base/session-move.ts:14` |
| [`rewriteSessionPaths`](#interface-rewriteSessionPaths) | function | ×0 | ×0 | Replaces `fromDir` by `toDir` wherever `fromDir` stands as a whole path prefix. | `src/base/session-move.ts:20-23` |

<a id="interface-lastSlotDir"></a>

**`lastSlotDir`** · `src/base/session-move.ts:17` · constant · ×2 files · ×3 uses

```ts
export const lastSlotDir
```

The slot folder the session ran in last, null before its first run.

<a id="interface-moveSession"></a>

**`moveSession`** · `src/base/session-move.ts:29-40` · function · ×2 files · ×2 uses

```ts
export async function moveSession(session: Session, sessionFile: string | null, slotDir: string): Promise<void>
```

Points the session's folder at `slotDir`. Its file (null before its first run) is rewritten, atomically, only where it
names a slot no longer behind the folder: a header from before session folders, a resolved path in a tool's output.

<a id="interface-sessionFolder"></a>

**`sessionFolder`** · `src/base/session-move.ts:14` · constant · ×2 files · ×3 uses

```ts
export const sessionFolder
```

The folder the session works in: its header's cwd.

<a id="interface-rewriteSessionPaths"></a>

**`rewriteSessionPaths`** · `src/base/session-move.ts:20-23` · function · ×0 files · ×0 uses

```ts
export function rewriteSessionPaths(text: string, fromDir: string, toDir: string): string
```

Replaces `fromDir` by `toDir` wherever `fromDir` stands as a whole path prefix.
