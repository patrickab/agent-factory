# `src/base/config.ts`

Parses factory.yaml and role prompts as the task's base commit holds them; runs after_create hooks.

Reads the repo's side of a task (`factory.yaml`, `.factory/agents/coder.md`, `reviewer.md`) from a git commit (`git ls-tree`/`git show`), never from the working tree the coder edits. `parseFactoryConfig` validates the document strictly (unknown top-level or hook keys are errors, gates are argv lists, `merge_gates` falls back to `gates`, `push` boolean, `protected` globs default to `.factory/**`, the `settings` section checked against the repo settings). It also parses the optional `review_preview` declaration (start/stop argv, user_visible globs, ready_timeout_s default 300). Also runs `hooks.after_create` with a timeout and matches protected paths with Bun.Glob.

Consumes:
- git.ts git() over an Exec
- run.ts Exec and timedOut
- settings.ts checkSettings (the `settings` section)
- util.ts errorText, isRecord, outputTail
- Bun.YAML, Bun.Glob, Bun.file

Provides:
- FactoryConfig, ReviewPreview, TaskFiles types
- parseFactoryConfig, parseFactoryYaml, loadTaskFiles(exec, root, base)
- runAfterCreate, hookTimeoutMs
- protectedPaths, rolePromptText, DEFAULT_PROTECTED

Invariants:
- factory.yaml and role prompts are read at the task's base commit, never the working tree
- Unknown keys fail (a misspelt task_gates must not pass); `preview` is known but belongs to the backend and is never read
- `settings` is only checked here (an unknown key or a value outside its schema throws naming it), not returned: the settings that apply are read from the default branch by settings.ts
- `review_preview` is absent from the config when undeclared; an invalid shape throws an Error starting `factory.yaml: review_preview`
- A missing or empty factory.yaml means no hooks and no gates

Facts:
- hookTimeoutMs is 10 min, overridable by FACTORY_HOOK_TIMEOUT_MS (tests)

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/base/git.ts`](git.ts.md)
- [`src/base/run.ts`](run.ts.md)
- [`src/base/settings.ts`](settings.ts.md)
- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/base/settings.ts`](settings.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/task/pipeline.ts`](../task/pipeline.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/review-preview.ts`](../wave/review-preview.ts.md)
- [`src/wave/wave-process.ts`](../wave/wave-process.ts.md)
- [`src/wave/wave-review.ts`](../wave/wave-review.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`loadTaskFiles`](#interface-loadTaskFiles) | function | ×9 | ×13 | `factory.yaml` and the role prompts of commit `base` in the repository of `root`. Throws on a `factory.yaml` that does… | `src/base/config.ts:196-206` |
| [`FactoryConfig`](#interface-FactoryConfig) | interface | ×5 | ×8 |  | `src/base/config.ts:18-49` |
| [`hookTimeoutMs`](#interface-hookTimeoutMs) | function | ×2 | ×3 | The limit of one hook run (`after_create`, `after_merge`): 10 min, `FACTORY_HOOK_TIMEOUT_MS` in tests. | `src/base/config.ts:64-66` |
| [`runAfterCreate`](#interface-runAfterCreate) | function | ×2 | ×2 | Runs `hooks` (default: `hooks.after_create` of the worktree's `factory.yaml`) in `worktree`; throws on the first that… | `src/base/config.ts:69-77` |
| [`ReviewPreview`](#interface-ReviewPreview) | interface | ×1 | ×2 |  | `src/base/config.ts:51-56` |
| [`TaskFiles`](#interface-TaskFiles) | interface | ×1 | ×3 |  | `src/base/config.ts:186-190` |
| [`parseFactoryConfig`](#interface-parseFactoryConfig) | function | ×1 | ×1 | `raw` is the parsed YAML document. A missing or empty file (`undefined`, `null`) means no hooks and no gates. | `src/base/config.ts:123-162` |
| [`parseFactoryYaml`](#interface-parseFactoryYaml) | function | ×1 | ×1 | `factory.yaml` text as `parseFactoryConfig` reads it. Throws an `Error` starting `factory.yaml:`. | `src/base/config.ts:165-173` |
| [`protectedPaths`](#interface-protectedPaths) | function | ×1 | ×1 | The paths of `paths` that a protected glob matches, and every rendered map file whatever the globs. | `src/base/config.ts:176-179` |
| [`DEFAULT_PROTECTED`](#interface-DEFAULT_PROTECTED) | constant | ×0 | ×0 |  | `src/base/config.ts:61` |
| [`rolePromptText`](#interface-rolePromptText) | function | ×0 | ×0 | A role file's prompt: its text without a leading YAML frontmatter block. | `src/base/config.ts:182-184` |

<a id="interface-loadTaskFiles"></a>

**`loadTaskFiles`** · `src/base/config.ts:196-206` · function · ×9 files · ×13 uses

```ts
export async function loadTaskFiles(exec: Exec, root: string, base: string): Promise<TaskFiles>
```

`factory.yaml` and the role prompts of commit `base` in the repository of `root`. Throws on a `factory.yaml` that does not parse.

<a id="interface-FactoryConfig"></a>

**`FactoryConfig`** · `src/base/config.ts:18-49` · interface · ×5 files · ×8 uses

```ts
export interface FactoryConfig
```

<a id="interface-hookTimeoutMs"></a>

**`hookTimeoutMs`** · `src/base/config.ts:64-66` · function · ×2 files · ×3 uses

```ts
export function hookTimeoutMs(): number
```

The limit of one hook run (`after_create`, `after_merge`): 10 min, `FACTORY_HOOK_TIMEOUT_MS` in tests.

<a id="interface-runAfterCreate"></a>

**`runAfterCreate`** · `src/base/config.ts:69-77` · function · ×2 files · ×2 uses

```ts
export async function runAfterCreate(exec: Exec, worktree: string, hooks?: string[][]): Promise<void>
```

Runs `hooks` (default: `hooks.after_create` of the worktree's `factory.yaml`) in `worktree`; throws on the first that fails.

<a id="interface-ReviewPreview"></a>

**`ReviewPreview`** · `src/base/config.ts:51-56` · interface · ×1 files · ×2 uses

```ts
export interface ReviewPreview
```

<a id="interface-TaskFiles"></a>

**`TaskFiles`** · `src/base/config.ts:186-190` · interface · ×1 files · ×3 uses

```ts
export interface TaskFiles
```

<a id="interface-parseFactoryConfig"></a>

**`parseFactoryConfig`** · `src/base/config.ts:123-162` · function · ×1 files · ×1 uses

```ts
export function parseFactoryConfig(raw: unknown): FactoryConfig
```

`raw` is the parsed YAML document. A missing or empty file (`undefined`, `null`) means no hooks and no gates.

<a id="interface-parseFactoryYaml"></a>

**`parseFactoryYaml`** · `src/base/config.ts:165-173` · function · ×1 files · ×1 uses

```ts
export function parseFactoryYaml(text: string): FactoryConfig
```

`factory.yaml` text as `parseFactoryConfig` reads it. Throws an `Error` starting `factory.yaml:`.

<a id="interface-protectedPaths"></a>

**`protectedPaths`** · `src/base/config.ts:176-179` · function · ×1 files · ×1 uses

```ts
export function protectedPaths(paths: string[], globs: string[]): string[]
```

The paths of `paths` that a protected glob matches, and every rendered map file whatever the globs.

<a id="interface-DEFAULT_PROTECTED"></a>

**`DEFAULT_PROTECTED`** · `src/base/config.ts:61` · constant · ×0 files · ×0 uses

```ts
export const DEFAULT_PROTECTED
```

<a id="interface-rolePromptText"></a>

**`rolePromptText`** · `src/base/config.ts:182-184` · function · ×0 files · ×0 uses

```ts
export function rolePromptText(content: string): string
```

A role file's prompt: its text without a leading YAML frontmatter block.
