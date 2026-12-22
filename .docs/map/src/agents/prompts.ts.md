# `src/agents/prompts.ts`

The factory's prompt fragments per role (read-only roles' texts read from their role files) and the scout report spec.

One string constant per fragment. PROMPT_SCOUT, PROMPT_REVIEWER, PROMPT_ORCHESTRATOR (which includes the task rules), PROMPT_ARCHITECT and PROMPT_COMMITTER are the bodies of roles/<role>.role.md, and PROMPT_READ_ONLY_SHELL is roles/read-only-shell.md, all read at import. A t3 thread gets the same text from its role file, so the role file is the one home of a read-only role's prompt. The coder, documenter and fast-lane prompts stay inline.

Consumes:
- roles/*.role.md bodies and roles/read-only-shell.md (read synchronously at import)
- ScoutLength type from src/agents/scouts.ts

Provides:
- PROMPT_* constants, ROLES_DIR, MAP_READ_LINE, CODER_REQUEST_LINE, SCOUT_REPORT_SECTIONS (names only), SCOUT_REPORT_HEAD_COUNT, SCOUT_MEMORY_SECTION, SCOUT_REPORT_BUDGETS, SCOUT_BRIEF_INSTRUCTION

Invariants:
- compose matches a part to its fragment by string value, so every fragment must be a distinct string export
- A role file body is read as harness-bridge's loadRole reads it (text after the frontmatter, trimmed): Pi and thread get the same text
- Import throws when the scout role file asks for no section of SCOUT_REPORT_SECTIONS
- SCOUT_REPORT_HEAD_COUNT (2: RESULT, ANSWERS) defines what the supervisor's scout notice carries
- The ask rule and structured-ask wording exist twice: private constants here for the coder, literal text in roles/orchestrator.role.md; PROMPT_ESCALATE_DISPROPORTIONATE is also literal in the orchestrator and architect role files
- The structured-ask wording must match the fields of src/base/decision-ask.ts; the orchestrator's closing lines must match orchestration_done's fields

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/scouts.ts`](scouts.ts.md)

## Imported by

- [`src/actions/actions-scouts.ts`](../actions/actions-scouts.ts.md)
- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/scout-runner.ts`](scout-runner.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ROLES_DIR`](#interface-ROLES_DIR) | constant | ×2 | ×2 | The read-only roles' role files (harness-bridge's role file format) and the files they load as context. | `src/agents/prompts.ts:16` |
| [`SCOUT_MEMORY_SECTION`](#interface-SCOUT_MEMORY_SECTION) | constant | ×2 | ×2 | The report's last section, appended by the scout runner from its written log, never asked of the model. | `src/agents/prompts.ts:135` |
| [`CODER_REQUEST_LINE`](#interface-CODER_REQUEST_LINE) | constant | ×1 | ×1 | The line every coder's first message ends with. | `src/agents/prompts.ts:124` |
| [`MAP_READ_LINE`](#interface-MAP_READ_LINE) | constant | ×1 | ×6 | The line every role's map parts carry. | `src/agents/prompts.ts:121` |
| [`PROMPT_ARCHITECT`](#interface-PROMPT_ARCHITECT) | constant | ×1 | ×1 | The architect (src/plan/architect.ts; owner decision 2026-12-01: tier big, thinking medium, its inputs injected into… | `src/agents/prompts.ts:100` |
| [`PROMPT_CODER`](#interface-PROMPT_CODER) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:74-85` |
| [`PROMPT_COMMITTER`](#interface-PROMPT_COMMITTER) | constant | ×1 | ×1 | The commit-message writer's role (`task/commit-writer.ts`). | `src/agents/prompts.ts:103` |
| [`PROMPT_DOCUMENTER`](#interface-PROMPT_DOCUMENTER) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:87-92` |
| [`PROMPT_FAST_LANE`](#interface-PROMPT_FAST_LANE) | constant | ×1 | ×2 |  | `src/agents/prompts.ts:112-118` |
| [`PROMPT_ORCHESTRATOR`](#interface-PROMPT_ORCHESTRATOR) | constant | ×1 | ×1 | The orchestrator's role, its way of cutting tasks and the shape of a task. | `src/agents/prompts.ts:97` |
| [`PROMPT_READ_ONLY_SHELL`](#interface-PROMPT_READ_ONLY_SHELL) | constant | ×1 | ×4 | The roles that never write: their `bash` refuses a writing command (`pi/read-only-bash.ts`), this says why. Every… | `src/agents/prompts.ts:110` |
| [`PROMPT_REVIEWER`](#interface-PROMPT_REVIEWER) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:94` |
| [`PROMPT_SCOUT`](#interface-PROMPT_SCOUT) | constant | ×1 | ×1 | The scout's role, how it works and its report's shape. | `src/agents/prompts.ts:106` |
| [`SCOUT_BRIEF_INSTRUCTION`](#interface-SCOUT_BRIEF_INSTRUCTION) | constant | ×1 | ×1 | The scout's closing line, the last part of its first message. | `src/agents/prompts.ts:145` |
| [`SCOUT_REPORT_BUDGETS`](#interface-SCOUT_REPORT_BUDGETS) | constant | ×1 | ×1 | The report budget of each scout length: it follows the questions, so `PROMPT_SCOUT` stays a shared cache prefix. | `src/agents/prompts.ts:138-142` |
| [`SCOUT_REPORT_HEAD_COUNT`](#interface-SCOUT_REPORT_HEAD_COUNT) | constant | ×1 | ×2 |  | `src/agents/prompts.ts:133` |
| [`SCOUT_REPORT_SECTIONS`](#interface-SCOUT_REPORT_SECTIONS) | constant | ×1 | ×2 | The scout report's sections in order, as `PROMPT_SCOUT` asks for them. The first `SCOUT_REPORT_HEAD_COUNT` form its… | `src/agents/prompts.ts:130` |
| [`PROMPT_ESCALATE_DISPROPORTIONATE`](#interface-PROMPT_ESCALATE_DISPROPORTIONATE) | constant | ×0 | ×0 | One wording for the roles that turn requirements into work: the orchestrator, the architect and the coder. | `src/agents/prompts.ts:26-27` |

<a id="interface-ROLES_DIR"></a>

**`ROLES_DIR`** · `src/agents/prompts.ts:16` · constant · ×2 files · ×2 uses

```ts
export const ROLES_DIR
```

The read-only roles' role files (harness-bridge's role file format) and the files they load as context.

<a id="interface-SCOUT_MEMORY_SECTION"></a>

**`SCOUT_MEMORY_SECTION`** · `src/agents/prompts.ts:135` · constant · ×2 files · ×2 uses

```ts
export const SCOUT_MEMORY_SECTION
```

The report's last section, appended by the scout runner from its written log, never asked of the model.

<a id="interface-CODER_REQUEST_LINE"></a>

**`CODER_REQUEST_LINE`** · `src/agents/prompts.ts:124` · constant · ×1 files · ×1 uses

```ts
export const CODER_REQUEST_LINE
```

The line every coder's first message ends with.

<a id="interface-MAP_READ_LINE"></a>

**`MAP_READ_LINE`** · `src/agents/prompts.ts:121` · constant · ×1 files · ×6 uses

```ts
export const MAP_READ_LINE
```

The line every role's map parts carry.

<a id="interface-PROMPT_ARCHITECT"></a>

**`PROMPT_ARCHITECT`** · `src/agents/prompts.ts:100` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_ARCHITECT
```

The architect (src/plan/architect.ts; owner decision 2026-12-01: tier big, thinking medium, its inputs injected into its brief).

<a id="interface-PROMPT_CODER"></a>

**`PROMPT_CODER`** · `src/agents/prompts.ts:74-85` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_CODER
```

<a id="interface-PROMPT_COMMITTER"></a>

**`PROMPT_COMMITTER`** · `src/agents/prompts.ts:103` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_COMMITTER
```

The commit-message writer's role (`task/commit-writer.ts`).

<a id="interface-PROMPT_DOCUMENTER"></a>

**`PROMPT_DOCUMENTER`** · `src/agents/prompts.ts:87-92` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_DOCUMENTER
```

<a id="interface-PROMPT_FAST_LANE"></a>

**`PROMPT_FAST_LANE`** · `src/agents/prompts.ts:112-118` · constant · ×1 files · ×2 uses

```ts
export const PROMPT_FAST_LANE
```

<a id="interface-PROMPT_ORCHESTRATOR"></a>

**`PROMPT_ORCHESTRATOR`** · `src/agents/prompts.ts:97` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_ORCHESTRATOR
```

The orchestrator's role, its way of cutting tasks and the shape of a task.

<a id="interface-PROMPT_READ_ONLY_SHELL"></a>

**`PROMPT_READ_ONLY_SHELL`** · `src/agents/prompts.ts:110` · constant · ×1 files · ×4 uses

```ts
export const PROMPT_READ_ONLY_SHELL
```

The roles that never write: their `bash` refuses a writing command (`pi/read-only-bash.ts`), this says why. Every
read-only role file loads it as a context file.

<a id="interface-PROMPT_REVIEWER"></a>

**`PROMPT_REVIEWER`** · `src/agents/prompts.ts:94` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_REVIEWER
```

<a id="interface-PROMPT_SCOUT"></a>

**`PROMPT_SCOUT`** · `src/agents/prompts.ts:106` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_SCOUT
```

The scout's role, how it works and its report's shape.

<a id="interface-SCOUT_BRIEF_INSTRUCTION"></a>

**`SCOUT_BRIEF_INSTRUCTION`** · `src/agents/prompts.ts:145` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_BRIEF_INSTRUCTION
```

The scout's closing line, the last part of its first message.

<a id="interface-SCOUT_REPORT_BUDGETS"></a>

**`SCOUT_REPORT_BUDGETS`** · `src/agents/prompts.ts:138-142` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_REPORT_BUDGETS: Record<ScoutLength, string>
```

The report budget of each scout length: it follows the questions, so `PROMPT_SCOUT` stays a shared cache prefix.

<a id="interface-SCOUT_REPORT_HEAD_COUNT"></a>

**`SCOUT_REPORT_HEAD_COUNT`** · `src/agents/prompts.ts:133` · constant · ×1 files · ×2 uses

```ts
export const SCOUT_REPORT_HEAD_COUNT
```

<a id="interface-SCOUT_REPORT_SECTIONS"></a>

**`SCOUT_REPORT_SECTIONS`** · `src/agents/prompts.ts:130` · constant · ×1 files · ×2 uses

```ts
export const SCOUT_REPORT_SECTIONS
```

The scout report's sections in order, as `PROMPT_SCOUT` asks for them. The first `SCOUT_REPORT_HEAD_COUNT` form its
head (RESULT, ANSWERS): the supervisor's notice carries only the head, the later ones stay in the report file.

<a id="interface-PROMPT_ESCALATE_DISPROPORTIONATE"></a>

**`PROMPT_ESCALATE_DISPROPORTIONATE`** · `src/agents/prompts.ts:26-27` · constant · ×0 files · ×0 uses

```ts
export const PROMPT_ESCALATE_DISPROPORTIONATE
```

One wording for the roles that turn requirements into work: the orchestrator, the architect and the coder.
