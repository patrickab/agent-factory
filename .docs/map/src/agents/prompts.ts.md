# `src/agents/prompts.ts`

The factory's own prompt fragments per role and the scout report spec (sections, budgets).

One string constant per fragment, plus the scout report sections and budgets. PROMPT_TASK_AGENT_RULES, shared by coder and documenter, requires a handoff of at most ten lines at the end of every report and names the output-limit mechanics and the sender line of messages. PROMPT_ORCHESTRATOR also covers answering a coder's limit report, rulings on tasks stopped at the output limit, tasks.cancel by key, merged tasks' handoffs, the output notice, and the orchestration_done closing (deviations, owner changes, limits, breaking; each entry but breaking marked owner or internal). Which role gets which fragment is the role table's business.

Consumes:
- ScoutLength type from src/agents/scouts.ts

Provides:
- PROMPT_* constants, CODER_REQUEST_LINE, SCOUT_REPORT_SECTIONS, SCOUT_REPORT_HEAD_COUNT, SCOUT_MEMORY_SECTION, SCOUT_REPORT_BUDGETS, SCOUT_BRIEF_INSTRUCTION

Invariants:
- compose matches a part to its fragment by string value, so every fragment must be a distinct string export
- Child pi runs with --no-context-files: a role reads exactly its declared fragments
- SCOUT_REPORT_HEAD_COUNT (2: RESULT, ANSWERS) defines what the supervisor's scout notice carries; the later sections and MEMORY stay in the report file
- The scout's report budget follows the questions so PROMPT_SCOUT stays a shared cache prefix
- The prompt lines on output limits, sender lines and tasks.cancel must match the mechanisms as built (limits in src/task, ruling in src/wave)
- The orchestrator's closing line must match orchestration_done's fields and audience values (src/pi/reviewer-tool.ts); only owner entries reach the plan's owner-notes.md
- The output-limit handoff refers to the Handoff bullet, so that bullet stays in PROMPT_TASK_AGENT_RULES
- Coders and orchestrators ask the supervisor only, never the owner: the ask rule (four triggers) and the structured-ask wording are one private constant each, shared by the coder's Ask rule and the orchestrator's ask rules; the coder records its own decisions in its handoff, the orchestrator in orchestration_done's decisions
- The structured-ask wording must match the fields of src/base/decision-ask.ts (question, problem, implications, options with one recommended, default)

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/scouts.ts`](scouts.ts.md)

## Imported by

- [`src/actions/actions-scouts.ts`](../actions/actions-scouts.ts.md)
- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/agents/scout-runner.ts`](scout-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SCOUT_MEMORY_SECTION`](#interface-SCOUT_MEMORY_SECTION) | constant | ×2 | ×2 | The report's last section, appended by the scout runner from its written log, never asked of the model. | `src/agents/prompts.ts:265` |
| [`CODER_REQUEST_LINE`](#interface-CODER_REQUEST_LINE) | constant | ×1 | ×1 | The line every coder's first message ends with. | `src/agents/prompts.ts:249` |
| [`MAP_READ_LINE`](#interface-MAP_READ_LINE) | constant | ×1 | ×6 | The line every role's map parts carry. | `src/agents/prompts.ts:246` |
| [`PROMPT_ARCHITECT`](#interface-PROMPT_ARCHITECT) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:214-235` |
| [`PROMPT_CODER`](#interface-PROMPT_CODER) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:60-71` |
| [`PROMPT_DOCUMENTER`](#interface-PROMPT_DOCUMENTER) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:73-78` |
| [`PROMPT_FAST_LANE`](#interface-PROMPT_FAST_LANE) | constant | ×1 | ×2 |  | `src/agents/prompts.ts:237-243` |
| [`PROMPT_ORCHESTRATOR`](#interface-PROMPT_ORCHESTRATOR) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:104-189` |
| [`PROMPT_READ_ONLY_SHELL`](#interface-PROMPT_READ_ONLY_SHELL) | constant | ×1 | ×4 | The architect (src/plan/architect.ts; owner decision 2026-12-01: tier big, thinking medium, its inputs injected into… | `src/agents/prompts.ts:209-212` |
| [`PROMPT_REVIEWER`](#interface-PROMPT_REVIEWER) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:80-102` |
| [`PROMPT_SCOUT`](#interface-PROMPT_SCOUT) | constant | ×1 | ×1 | The scout's role, how it works and its report's shape: its first message's stable head. | `src/agents/prompts.ts:275-291` |
| [`PROMPT_TASKS`](#interface-PROMPT_TASKS) | constant | ×1 | ×1 |  | `src/agents/prompts.ts:191-205` |
| [`SCOUT_BRIEF_INSTRUCTION`](#interface-SCOUT_BRIEF_INSTRUCTION) | constant | ×1 | ×1 | The scout's closing line, the last part of its first message. | `src/agents/prompts.ts:294` |
| [`SCOUT_REPORT_BUDGETS`](#interface-SCOUT_REPORT_BUDGETS) | constant | ×1 | ×1 | The report budget of each scout length: it follows the questions, so `PROMPT_SCOUT` stays a shared cache prefix. | `src/agents/prompts.ts:268-272` |
| [`SCOUT_REPORT_HEAD_COUNT`](#interface-SCOUT_REPORT_HEAD_COUNT) | constant | ×1 | ×2 |  | `src/agents/prompts.ts:263` |
| [`SCOUT_REPORT_SECTIONS`](#interface-SCOUT_REPORT_SECTIONS) | constant | ×1 | ×2 | The scout report's sections in order, each with what goes in it. The first `SCOUT_REPORT_HEAD_COUNT` form its head… | `src/agents/prompts.ts:255-262` |
| [`PROMPT_ESCALATE_DISPROPORTIONATE`](#interface-PROMPT_ESCALATE_DISPROPORTIONATE) | constant | ×0 | ×0 | One wording for the roles that turn requirements into work: the orchestrator, the architect and the coder. | `src/agents/prompts.ts:12-13` |

<a id="interface-SCOUT_MEMORY_SECTION"></a>

**`SCOUT_MEMORY_SECTION`** · `src/agents/prompts.ts:265` · constant · ×2 files · ×2 uses

```ts
export const SCOUT_MEMORY_SECTION
```

The report's last section, appended by the scout runner from its written log, never asked of the model.

<a id="interface-CODER_REQUEST_LINE"></a>

**`CODER_REQUEST_LINE`** · `src/agents/prompts.ts:249` · constant · ×1 files · ×1 uses

```ts
export const CODER_REQUEST_LINE
```

The line every coder's first message ends with.

<a id="interface-MAP_READ_LINE"></a>

**`MAP_READ_LINE`** · `src/agents/prompts.ts:246` · constant · ×1 files · ×6 uses

```ts
export const MAP_READ_LINE
```

The line every role's map parts carry.

<a id="interface-PROMPT_ARCHITECT"></a>

**`PROMPT_ARCHITECT`** · `src/agents/prompts.ts:214-235` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_ARCHITECT
```

<a id="interface-PROMPT_CODER"></a>

**`PROMPT_CODER`** · `src/agents/prompts.ts:60-71` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_CODER
```

<a id="interface-PROMPT_DOCUMENTER"></a>

**`PROMPT_DOCUMENTER`** · `src/agents/prompts.ts:73-78` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_DOCUMENTER
```

<a id="interface-PROMPT_FAST_LANE"></a>

**`PROMPT_FAST_LANE`** · `src/agents/prompts.ts:237-243` · constant · ×1 files · ×2 uses

```ts
export const PROMPT_FAST_LANE
```

<a id="interface-PROMPT_ORCHESTRATOR"></a>

**`PROMPT_ORCHESTRATOR`** · `src/agents/prompts.ts:104-189` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_ORCHESTRATOR
```

<a id="interface-PROMPT_READ_ONLY_SHELL"></a>

**`PROMPT_READ_ONLY_SHELL`** · `src/agents/prompts.ts:209-212` · constant · ×1 files · ×4 uses

```ts
export const PROMPT_READ_ONLY_SHELL
```

The architect (src/plan/architect.ts; owner decision 2026-12-01: tier big, thinking medium, its inputs injected into its brief).
The roles that never write: their `bash` refuses a writing command (`pi/read-only-bash.ts`), this says why.

<a id="interface-PROMPT_REVIEWER"></a>

**`PROMPT_REVIEWER`** · `src/agents/prompts.ts:80-102` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_REVIEWER
```

<a id="interface-PROMPT_SCOUT"></a>

**`PROMPT_SCOUT`** · `src/agents/prompts.ts:275-291` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_SCOUT
```

The scout's role, how it works and its report's shape: its first message's stable head.

<a id="interface-PROMPT_TASKS"></a>

**`PROMPT_TASKS`** · `src/agents/prompts.ts:191-205` · constant · ×1 files · ×1 uses

```ts
export const PROMPT_TASKS
```

<a id="interface-SCOUT_BRIEF_INSTRUCTION"></a>

**`SCOUT_BRIEF_INSTRUCTION`** · `src/agents/prompts.ts:294` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_BRIEF_INSTRUCTION
```

The scout's closing line, the last part of its first message.

<a id="interface-SCOUT_REPORT_BUDGETS"></a>

**`SCOUT_REPORT_BUDGETS`** · `src/agents/prompts.ts:268-272` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_REPORT_BUDGETS: Record<ScoutLength, string>
```

The report budget of each scout length: it follows the questions, so `PROMPT_SCOUT` stays a shared cache prefix.

<a id="interface-SCOUT_REPORT_HEAD_COUNT"></a>

**`SCOUT_REPORT_HEAD_COUNT`** · `src/agents/prompts.ts:263` · constant · ×1 files · ×2 uses

```ts
export const SCOUT_REPORT_HEAD_COUNT
```

<a id="interface-SCOUT_REPORT_SECTIONS"></a>

**`SCOUT_REPORT_SECTIONS`** · `src/agents/prompts.ts:255-262` · constant · ×1 files · ×2 uses

```ts
export const SCOUT_REPORT_SECTIONS
```

The scout report's sections in order, each with what goes in it. The first `SCOUT_REPORT_HEAD_COUNT` form its head (RESULT,
ANSWERS): the supervisor's notice carries only the head, the later ones stay in the report file.

<a id="interface-PROMPT_ESCALATE_DISPROPORTIONATE"></a>

**`PROMPT_ESCALATE_DISPROPORTIONATE`** · `src/agents/prompts.ts:12-13` · constant · ×0 files · ×0 uses

```ts
export const PROMPT_ESCALATE_DISPROPORTIONATE
```

One wording for the roles that turn requirements into work: the orchestrator, the architect and the coder.
