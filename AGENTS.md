# agent-factory

What the factory is and how it works: `README.md`. Its views: `VIEWS.md`. This file holds the rules that every change keeps.

## Design rules

### Two readers, two forms
- **For agents**: everything the factory puts into a model's context (tool results, notices, follow-ups, prefixes) is
  written for an agent: short text, the state, what matters in it, `next:` with the actions valid now. No decoration
- **For people**: everything a user sees (Pi's TUI, gigachad-bot) is rendered for reading, from the
  structured data of the same event, never by parsing the agent's text
- One view model per event kind, one renderer per surface. The surfaces show the same cards with the same content
- The readable form is the default. A switch shows exactly what the agent has in context
- Every factory event carries the factory's icon, whether it is a tool call or a notice
- A timeline shows events in the order they happened. Nothing is regrouped
- Events that need a ruling (a question, a rejection, a block) stand out; information (merged, retried, synced) is quiet
- Whatever of a run reaches the supervisor's context is traceable for the user: the supervisor's answers and
  decisions are events like every other

### Safety
- Nothing reaches a branch but one commit that was rebased onto its target and passed the gates on exactly that tree.
  A target only fast-forwards. No feature weakens this, and none adds a second way in
- Whoever approves a change did not write it: the reviewer judges and may start `fix:` tasks, it never edits
- Delivery is exactly once per event, also across restarts
- A step that changes a worktree is all or nothing: snapshot first, restore on any failure
- Never merge text with git's `union` driver: it keeps both versions of changed lines

### Determinism over memory
- What can be known from state is done by the factory, not asked of an agent: which waves list a contract,
  which files a task has read, when a wave may start, which decisions were taken
- Feedback, questions to the supervisor and notes to it are tools. No agent needs a shell command or a rule it must
  remember to take part

### Parallel work
- Tasks and waves run in parallel by default, also on the same files. Order comes only from `after`
- Shared interfaces are settled in contracts before work starts; a wave's orchestrator writes contract facts and the
  supervisor changes them (`contracts.apply`), and the factory tells the changed fact to the orchestrators of the
  waves listing it (to the tasks of a wave declared with tasks); each orchestrator judges which of its coders it
  affects
- A plan is declared whole and stays correctable (the brainstorm's specifications, `tasks.update`, `waves.update`, `waves.add`, `contracts.apply`)
- New features register themselves from their own module. A shared table that every feature edits is a conflict
  between every pair of parallel waves
- Docs are written once per wave by one task, from the code as built

### Autonomy
- A run never stops for the user. The supervisor decides, records each decision, and reports them at the end
- A second rejection on one topic becomes a rule in the contract, not another patch

### Formats
- No version fields, no legacy readers, no legacy folders in the code. The one exception: the `version` of the published answers (below)
- Published answers (`waves.list`, `brainstorm.get`, `plans.get`, `agent-factory/answers`) are a wire format whose consumers are older than the factory: change them additively. A break (a removed or retyped path) raises that answer's `version` (a `brainstorm.get` break also raises `waves.list`, which nests it) in `ANSWER_VERSIONS` (`src/answers.ts`) and regenerates `src/answer-shapes.json` with `bun scripts/answer-samples.ts`
- A format change ships with a one-time script `scripts/(migrate|remove|drop|backfill)-<name>.ts` that rewrites the existing files on every store (`~/.pi/agent/factory`, `~/.pi/memory_store`); a wave never deletes it. Promoting a release whose range adds it (`bun run promote`, `src/release.ts`) runs it once ever, from the new release, before that release is checked and becomes current; it does not wait for older runners. A failing script keeps the old release current and is never run again: the supervisor repairs by hand. Until the promotion the landed code runs nowhere, so stored formats and answers change additively: a reader of the release before must still read what the new one writes, or rollback is lost. The supervisor deletes the script in a later commit

### Cost
- Every agent's cost is stored with who caused it. Views show one sum; the split stays in the data
- A reviewer's context holds no diff of an earlier round
- Test runs share the machine: no gate may start processes outside the shared limit

## Simplicity

- Always the simplest and most maintainable solution: little code, easy to follow, one home for each piece of data and one path to read it. A feature that adds a second path beside an existing one, or a copy of data that already lives somewhere, is designed again first
- A fallback exists only for a failure that really happens
- The codebase must stay small enough to keep in one's head: a change that removes code is as welcome as one that adds a feature
- Before writing a helper, grep for its twin in the codebase (`util.ts` holds the factory's helpers; lock and file helpers live in memory-store, which `src/base/lock.ts` and `src/base/util.ts` re-export), Bun and the packages Pi provides: a second copy of a mechanism drifts from the first
- Trust what the factory produced: a schema is checked once, where it is owned; no re-validation, no field-by-field copy, no `?? zero` for a value never null: each extra check is one more rule to keep in step
- No knob, parameter, interface or export without a caller that sets it, and a test is not that caller: each is a path every reader follows and nobody runs
- Throw the error the caller needs where the fact is known: a wrapper that only re-codes an error is one more hop to read
- A function with one caller is inlined unless it names a real concept: a layer of one call only hides the code
- A comment says what the code cannot (a reason, an invariant, a trap): a header of at most about 8 lines, no doc that repeats the name or signature, no history, since a comment that retells the code goes stale with it

## Decision gates

Where a model, tier or thinking level is chosen or whether a stage runs is decided; each is marked `DECISION GATE:` in the code.
- Model of a role: `src/base/settings.ts` `roleModel`; rounds limit: `MAX_ROUNDS_LIMIT`/`maxRounds` setting
- Coder tier per task: `src/base/settings.ts` `coderModels` (spec `model`); change: `src/wave/wave-update.ts` (tasks.update)
- Task models and settings: `src/task/launch.ts` (settings), `src/wave/wave-task-steps.ts` `startLoneTask` (tasks.start run)
- Task tier and thinking level chosen by the supervisor per call: `src/actions/actions-tasks.ts` `tasks.start`; the level set in `src/pool/pi-slot-host-runner.ts`; tiers allowed per role: `src/base/settings.ts` `TASK_TIERS`, `taskCoderTier`
- Wave models, rounds, review and thinking: `src/wave/wave-declare.ts` `declareWave`; default level: `src/wave/wave-record.ts` `DEFAULT_THINKING`
- Orchestrator thinking and model: `src/wave/orchestrator.ts` `TURN_THINKING`, turn launch
- Architect model and thinking: `src/plan/architect.ts` `architectTurnResult`
- Reviewer and scout models: `src/wave/review-each.ts`, `src/agents/scouts.ts` `scoutAgent`
- Committer (commit-message writer of a workspace's land): the `scout` role's tier, no setting of its own: `src/task/commit-writer.ts`; a workspace's reviewer runs on the `reviewer` tier: `src/workspace/workspace-review-runner.ts`
- Scout tier: the supervisor's `mini` or `small`, refused for a factory agent's scout: `src/agents/scouts.ts` `scoutTier`
- Whether the architect runs: `src/plan/architect.ts` `architectPending`, `startArchitect`; `src/plan/architect-runner.ts` its one turn
- Thinking level of an approved specification's wave: `src/plan/plan-approval.ts` `startApprovedPlan`
- Which wave stage runs: `src/wave/wave-runner.ts` `step`; orchestrator ruling: `src/wave/wave-record.ts` `awaitsWaveRuling`
- Whether a task gets another round: `src/task/pipeline.ts`

## Tests

Tests are code every later change pays for. Write few, and only ones that would catch a real break.

1. Test what someone relies on, through the surface they use: the state they read, the commit that lands. A test of
   an internal shape or a call order breaks on every refactor and never on a real regression
2. Fake only the boundary you do not own (the model, the network, a CLI), and never write a fake of your own code. A
   test against your own stand-in only proves that you agree with yourself
3. One fact, one test, at the lowest layer that can show it; a table for its cases, not a test per clause. The same
   rule tested at five layers makes every change of it cost five rewrites
4. Never assert wording, the order of logs or argv. Assert the state, and that a secret or path is absent. Wording is
   meant to change
5. Each test owns its world (its dir, its ids, its processes) and waits on events, not on time. Shared globals and
   sleeps collide in parallel runs and flake under load

When a feature or its compatibility path is deleted, its tests go in the same change. A test that pins behaviour
nobody relies on is deleted, not adapted. The kits fake `pi`, git remotes and time; memory-store is the real library under a test root; no test reaches
a model or the network.

## Working on this repository
- A new action is one `action()` call in its namespace module `src/actions/actions-<namespace>.ts`; a new namespace is one line
  in `src/actions/namespaces.ts`; its actions, views and notices register from there. One registration serves the CLI and the
  Pi tool. A new action or field updates its spec (summary and params); `README.md` and `VIEWS.md` change only when a
  concept changes
- A namespace module only turns params into typed input and formats the answer. The step an action calls lives in its
  area and takes typed input (no `unknown` param value, no `ActionContext`), e.g. `src/wave/wave-retry.ts`,
  `src/wave/wave-task-steps.ts`
- A new agent role is one row in `ROLES` (`src/agents/agent-roles.ts`) plus its tools module; every role list derives from
  that table. Every launch of an agent goes through `runTaskCommand` or `runRoleChildOnce`, which append its agent
  record; a reader finds an agent's sessions from its records, never from a role's own paths
- No module under `src/pi/` runs an action in process: it calls the core through `factoryCall` or the `factory`
  tool's child (`src/pi/tool.ts`)
- Gates: `bun run types`, `bun scripts/changed-tests.ts` (`--all` for every test but the end-to-end scenarios). The scenarios (`src/scenarios/`, the real `pi` with a faked model) are the release check: `bun run scenarios`, and `bun run promote` runs them before it switches
- Modules live in one directory per area. A new module goes to the directory of its area, never to `src/` itself:

  | Directory | Holds |
  | --- | --- |
  | `src/base/` | Helpers every area shares: util, locks, detached jobs (`job.ts`), commands, spawn, git, memory store, `factory.yaml`, settings and `Schema`, models, the card model (`card.ts`) |
  | `src/pool/` | The machine-wide pools: the one pool, pi-slots and their host, test slots |
  | `src/agents/` | What an agent starts with and what it costs: the role table, agent records, launch contexts (composing, records, map parts), prompts, the run of every read-only role child (`role-child.ts`), scouts, metrics, map use |
  | `src/task/` | One task: its state, record, round pipeline, gates, merge, merge queue, steps that need no wave, runner |
  | `src/wave/` | One wave: its record, store and fold, declaration, queue, task start rules and task steps, gate proofs, the runner and its build and review stages, orchestrator, contracts, the wave's own fix tasks, the wave's look |
  | `src/plan/` | One plan: its store and state, approval, landing and its fix waves, the wave runner's plan stage, architect, brainstorm, points, feedback |
  | `src/workspace/` | The workspaces of outside agents: their records, sync, land and review steps, and the runners of the land and review jobs |
  | `src/stats/` | What a run records for the retro: the plan report, cold resumes, tool failures |
  | `src/views/` | The view models every surface renders: cards, tree rows, widget, details, the agent's text, the answers built from waves and plans, the plan card |
  | `src/notify/` | Notices, their exactly-once delivery record, decisions |
  | `src/actions/` | The action registry (`ACTIONS`, `callAction`), one module per namespace, the `factory` tool |
  | `src/pi/` | The Pi extension: task pipeline hooks, tools, notifier, TUI |
  | `src/` | The outside contract and entry points only: `core.ts`, `cli.ts`, `answers.ts`, `answer-samples.ts`, `release.ts` |
  | `src/scenarios/` | End-to-end scenario tests and their kit |

  A test file and a test kit live next to the module they test. A runner entry (`src/task/runner.ts`,
  `src/wave/wave-runner.ts`, `src/agents/scout-runner.ts`, `src/plan/architect-runner.ts`,
  `src/workspace/workspace-land-runner.ts`, `workspace-review-runner.ts`, `src/pool/pi-slot-host-runner.ts`) lives beside the module that spawns it: that module finds it through its own directory
- Areas import in one direction (the table's order). A module imports only its own tier or a lower one; type-only and
  dynamic relative imports count. `src/area-order.test.ts` holds the tier table and enforces it:

  `base` < `pool` < `agents` < `task` < `wave` < `plan` < `workspace` < `stats`, `views`, `notify` (one tier) < `actions` < `pi` and the entry points

  - `src/answers.ts` imports nothing, so every tier may import it
  - Entry points are every `src/*.ts` but `answers.ts`, and the runner entries. A runner entry is its process's
    composition root: it may import every tier and hands the lower modules what they need; no module imports it
  - A lower tier gets what a higher one owns as a parameter from its caller or the composing entry: no registry filled
    by an import's side effect, no dynamic import to dodge a cycle. A type a lower tier needs lives in the lowest tier
    that uses it
  - Not checked: tests, test kits, `src/test-preload.ts`, `src/scenarios/`, `scripts/`
- Wave code is split by concern; a change goes to the module of its concern (each module's header says which). The
  wave runner's stage modules (`src/wave/wave-process.ts`, `src/wave/wave-build.ts`, `src/wave/wave-review.ts`,
  `src/plan/plan-stage.ts`) are imported only by the runner, each other and tests, never by a namespace or domain
  module, the CLI or the Pi plugin
- Run a single test file with `env bun test <file>`: an output filter on some machines rewrites plain `bun test` output
  to a wrong summary
- Every enumeration has one home; everything else reads it, and a new member is added there and nowhere else. Every
  type and enumeration a client's answer reaches lives in `src/answers.ts`, which imports nothing
