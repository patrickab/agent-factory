# `src/task/commit-writer.ts`

Launches the committer role child that writes a conventional commit message from a diff no factory coder made.

Used by a workspace's landing to commit an outside agent's work. It composes the committer's prompt (the patch via reviewPatch, the format asked of it), runs one fresh read-only role child in the caller's slot, and parses the answer with parseCommitMessage; the caller stores the run's usage as the committer's cost.

Consumes:
- runRoleChild, composedPrompt, rateLimitError from src/agents/role-child.ts; compose from src/agents/context-launcher.ts
- roleTier from src/base/settings.ts (the `scout` role's tier)
- reviewPatch from src/task/reviewer.ts; COMMIT_MESSAGE_FORMAT, parseCommitMessage from src/task/commitmsg.ts; messageText from src/task/state.ts
- isAssistantEnd from src/pool/pi-slot-host.ts

Provides:
- writeCommitMessage(input): { message: CommitMessage | null, agent, usage }
- CommitWriterLaunch (slot, dir, caller, diff, settings, log, cancelled), CommitWriterRun

Invariants:
- The slot must be at a detached checkout (role-child refuses a branch checkout)
- message is null for an invalid answer and for a failed, cancelled, rate-limited or editing run; the caller falls back (commitMessageFallback)
- Each call is a new session id: no earlier committer context is resumed

Facts:
- DECISION GATE: the committer runs on the `scout` role's tier with thinking null; it has no setting of its own
- The patch is cut at 100,000 characters; the answer is a thread's handoff `message` or on Pi the last non-empty assistant text
- The agent handle is `committer:<caller.id>` (the caller kind without an id)

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/commitmsg.ts`](commitmsg.ts.md)
- [`src/task/reviewer.ts`](reviewer.ts.md)
- [`src/task/state.ts`](state.ts.md)

## Imported by

- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`writeCommitMessage`](#interface-writeCommitMessage) | function | ×1 | ×1 | One run of the committer on `input.diff`: its message, the launch it ran with and the usage of its messages. | `src/task/commit-writer.ts:50-73` |
| [`CommitWriterLaunch`](#interface-CommitWriterLaunch) | interface | ×0 | ×0 |  | `src/task/commit-writer.ts:28-40` |
| [`CommitWriterRun`](#interface-CommitWriterRun) | interface | ×0 | ×0 |  | `src/task/commit-writer.ts:42-47` |

<a id="interface-writeCommitMessage"></a>

**`writeCommitMessage`** · `src/task/commit-writer.ts:50-73` · function · ×1 files · ×1 uses

```ts
export async function writeCommitMessage(input: CommitWriterLaunch): Promise<CommitWriterRun>
```

One run of the committer on `input.diff`: its message, the launch it ran with and the usage of its messages.

<a id="interface-CommitWriterLaunch"></a>

**`CommitWriterLaunch`** · `src/task/commit-writer.ts:28-40` · interface · ×0 files · ×0 uses

```ts
export interface CommitWriterLaunch
```

<a id="interface-CommitWriterRun"></a>

**`CommitWriterRun`** · `src/task/commit-writer.ts:42-47` · interface · ×0 files · ×0 uses

```ts
export interface CommitWriterRun
```
