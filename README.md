# agent-factory

Background coding work for agents. A **task** is one request in its own git worktree and branch: a coder agent (Pi)
works on it in rounds, the repository's gates check every round, and a passed round lands on the target branch. A
**wave** is a planned set of tasks on one branch of its own: each task is reviewed, then how they fit together, and the
wave lands on its target as a whole. Agents and hosts reach the factory through one core (`src/core.ts`): the Pi
extension, a CLI (`factory`) and an MCP server (`factory-mcp`). State is plain files; there is no daemon.

The views (what agents read, what people see): `VIEWS.md`. Every action's parameters and contract: `factory actions`.

## Concepts

| Term | Meaning |
|---|---|
| **task** | One request, one worktree, one branch, run by a detached runner that drives `pi --mode rpc` |
| **round** | A coder turn, then the gates and the review; a failed round goes back to the coder, up to `maxRounds` |
| **gates** | The commands of the target's `factory.yaml` that must pass on exactly the tree that lands |
| **wave** | Declared tasks on the branch `<target>-<tag with / as ->`, started in the order of their `after`, then reviewed and merged by the wave's runner |
| **tag** | Path segments (`plugin/m1/w1`) grouping tasks and waves; filters match the tag or its prefix + `/` |
| **plan** | A memory-store store a wave works by: its contracts, its feedback and, under `run/`, the wave's home |
| **point** | Something a reviewer or coder noted that no round acted on (a minor finding, a `risk` or `contract_change` note, a handover to an ended task), with an id, a kind and a state `open` or `closed`. A plan's list is `run/points.jsonl` of the plan's store, appended by the factory only when a wave with a plan merges, and it outlives `waves.remove`; `points.close {plan, ids, drop?}` closes points or, with `drop: true`, removes them (`src/feature-points.ts`) |
| **contract** | Facts the tasks of a wave work by (`<plan>/run/contract/<name>/<fact>` or `<plan>/run/contract/<name>.md`); the wave's orchestrator writes them (`contract_write`) and the supervisor changes them (`contracts.apply`), a change as its changed parts (the fact's heading, its old and its new text) reaches the orchestrator of every orchestrated wave listing the contract, which tells only the coders it affects, and the started tasks of a wave declared with tasks; `contracts.apply` answers them as `orchestrators`, `notified`, `kept` and `done`. A direct edit of the store is caught by a coder's check before its next turn and reported to every wave listing the contract |
| **scout** | A read-only `pi` child that answers a concern from the repository's map and writes what it learns there |
| **rest** | No runner lives and the task waits (`waiting_approve`, `waiting_answer`, `blocked`), ended (`done`, `cancelled`; a message runs a `done` task outside a wave again) or was interrupted |
| **attention** | A rest that needs the supervisor: a question, a block, a rejection, waiting for approve, an interruption, tasks that can never start |
| **origin** | The Pi session that started a task or declared a wave: its notices go there |
| **card** | The readable form of an event, for people (`VIEWS.md`) |

Invariants every step keeps:

- Nothing reaches a target but a commit rebased onto it that passed the gates on exactly that tree; a target only
  fast-forwards. A wave's gates and reviewer see only the committed tree: a dirty worktree blocks it (`dirty`)
- Whoever approves a change did not write it: the reviewer judges and may add `fix:` tasks, it never edits. It has a
  shell to read the code before the change (`$FACTORY_BASE`) and run a test; `bash` refuses git commands that write,
  and a worktree it changed is put back and its verdict void
- A wave never waits silently: whatever needs the supervisor is a resting stage with a `detail` that says why
- Every notice reaches its origin once, also across restarts (`notified.jsonl`). One that needs an answer (what
  `tasks.wait` calls needing attention) is sent again as a one-line reminder while its state holds: 10, 30, then every
  60 minutes after its last sending, and whole when the origin's session starts. A look's notices start one turn at
  most, with the last of them, and only when one needs an answer
- A merged wave's notice lists the subjects of its commits, counts what the minors task fixed and left and the open points instead of listing the findings, and starts no turn. The supervisor is woken when a milestone ends: the merge after which every wave of the session under the same tag prefix (the tag without its last segment; a one-segment tag: every wave of the session in that repository) is merged or cancelled. That notice lists the milestone's waves with state, cost and commits, and the open points they left
- Sessions on one repository hear of each other through peer notes: one line each, read with the next message, never
  a turn, once per event and session, never to the session that caused it. A session with an open wave or task on the
  repository hears of another session's merge into a branch its work targets (`<branch> moved: <title> (<n> files)`,
  and whether `factory.yaml` changed), a change of the repository's settings (the keys), a `contracts.apply` of
  another session on a contract its waves list, and another session's wave blocked by `infra`. Every session also
  hears once, at the first new commit after it loaded the plugin, that the factory checkout moved on: the tool already runs the new code; the notices, the widget and the tool's schema stay old until the session reloads
- Work of a session found interrupted (a running state, no runner: a host restart, a killed runner) is retried once by
  that session's notifier (`tasks.retry`, `waves.retry`), which tells the session in a quiet line. A second
  interruption of the same task or wave is reported as an interrupted notice, for the supervisor to decide
- An agent at work that writes nothing for 20 minutes is a notice that needs an answer (`silentSince` of `tasks.get`
  and `waves.get`): a running coder while its turn is open (a tool call or model request hangs), a task's or wave's
  reviewer once it wrote in its step. Gates, hooks and merges run after the coder's turn ended and before the reviewer
  writes: they are no silence. Nothing is stopped, the supervisor decides
- A step that runs into a limit (`hooks.*` 10 min, the merge lock 60 s) records it in the task's
  session (`factory-timeout`) or the wave's log (`timeout`); `tasks.get` and `waves.get` list them as `timeouts`, the
  card's row next to `flaky` and `time`. Gates and reviewers have no limit

## How agents run: pi-slots

- A pi-slot is a worktree folder `~/git/worktrees/<repo>/slot-<n>` with one warm pi that loads the role-settings extension set (`src/pi-slots.ts`, `src/pi-slots-folder.ts`, `src/pi-slot-host.ts`). Every agent runs in one
- Assignment: reuse a free slot of the repository; else create one below the cap; else evict the least recently used free slot of any repository; else queue. A waiting task or wave shows `waits for a pi-slot`
- A child agent (a scout, or a standalone task's reviewer) never queues and may go above the cap
- A reused folder is reset to exactly its checkout
- The pi ends on eviction, after 30 min idle, or on stale code
- `FACTORY_PI_SLOTS` overrides the cap (default by memory: 2, 10 or 20)

## How a task runs

1. `tasks.start` spawns the runner (`src/runner.ts`), which takes a pi-slot (see above): a checkout of the task's branch
   (`launchTask` created it at the base); `hooks.after_create` runs there only when the packages do not match the checkout
2. The runner drives the slot's warm pi with `/factory start`; the extension (`src/pi/index.ts`) records
   the task and every step as `factory-*` session entries: the task's truth
3. After each coder turn: `gates`, the protected-path check, the test check and, with `review` on, the reviewer. A wave's
   task whose change lacks a test file it names goes back to its coder unreviewed (trigger `tests`, `runRound` in
   `src/pipeline.ts`). A problem goes back
   to the coder as the next round; out of rounds the task is `blocked`
   - A conflict with the target is no fault of the task's code: its round is not charged against `maxRounds`; after
     2 conflict rounds in a row (`CONFLICT_TASKS`, the wave's bound too) the next conflict blocks it, reason `conflict`
   - A wave task merges into the wave's branch on `gates` (the type check) plus the repository's `task_gates`, which
     this repository leaves empty. In a repository that lists tests in `task_gates`, a merge gate that fails runs the
     files that failed alone too (the gate's `gate-reruns` trailer) once more on the task's base, `FACTORY_TESTS` naming them. Failing there too, the failure
     is the base's: the task waits uncharged in `waiting_approve`, `base is red: <files>`, and once nothing else runs the
     wave blocks `infra` naming them. A later merge into the wave's branch, or `waves.retry`, merges the task again
4. A passed round is squashed into one commit (its message: a conventional title, else one the coder is asked for, its subject then becoming the task's title),
   rebased onto the target and merged through the merge queue (fast-forward), or waits in
   `waiting_approve` with `merge: review`. A wave task's merge runs `gates` and `task_gates`; a lone task's merge runs `merge_gates`
   - A wave's merge, after its merge gates passed, first commits the removal of the files its tasks name under
     `tests.acceptance` that its branch added (`deleteAcceptanceTests` in `src/merge.ts`); lasting tests stay
5. The runner ends when the task rests. `tasks.approve`, `tasks.retry`, `tasks.cancel` and `tasks.message` to a
   resting task start a runner for one command; a live runner gets `tasks.message` through the task's inbox
6. A coder may ask the supervisor (`factory_ask_supervisor`): the task rests `waiting_answer`, and the next
   `tasks.message` is the answer within the same round. A message to a `done` task outside a wave runs it again in
   the same session: its worktree (made again off the target's tip when it is gone) gets new rounds that merge as a new
   commit, and the task ends `done` again. A `done` task of a wave takes no message: more work goes to `waves.add`

**The fast lane.** `tasks.start {lane: "fast", role, tier, thinking, ...}` runs one agent of the role with a reduced system
prompt (the `fast-coder`/`fast-documenter` entries of `CONTEXTS` in `src/context-launcher.ts`) and, in its first message, the module map part (the module map rendered from the repository's store and the map's listing, no named files). It has no review and runs no gates or tests in its round: as soon as the agent ends, the change merges onto
the branch checked out where `tasks.start` ran. The type check (`gates`) runs after the merge (`runMerge` in
`src/pipeline.ts`); a failure resumes the same session as the next round, whose fix merges the same way; a failure that
persists blocks the task (`max_rounds: gates`, the supervisor's notice). `tier` and `thinking` are chosen per call, on any
`tasks.start`; the lane lives only in the task's `Settings` (`TASK_LANES` in `src/task-shape.ts`). A `tasks.start` tier
is one of its role's (`TASK_TIERS` in `src/settings.ts`), mini, small or big for `coder` and `documenter` alike,
whatever `roles.coder` lists; any other is refused naming the role's tiers.

## How a wave runs

Titles of a wave and of its tasks are conventional commit subjects (`type(scope): text` or `type: text`): `waves.start`, `waves.add`, `waves.update`, `tasks.start` and `tasks.update` refuse any other, so a squashed task commits under its own title and the coder is not asked for one. Tasks the factory adds itself (conflict and fix tasks) are titled `fix: ...`.

A wave task may name the files it changes: `files`, repository paths, a directory ending in `/`. Two entries overlap when they are equal or one directory holds the other. `waves.start` and `waves.add` refuse two tasks of the wave with overlapping files where neither waits for the other through `after` (transitively), and a task overlapping one of an open wave of the same repository and target that is not ordered with this wave through `after`; the refusal names both tasks (or the other wave's tag) and the path. A task without `files` is not checked (`checkFileOverlaps` in `src/wave-tasks.ts`).

A wave's task is one text (`request`) or fields: `change`, `contracts` as `{name, fact?}`, `facts` as map paths and `tests` as `{acceptance, unit, integration}` of `{file, interface, given, when, then}` (all lists empty: no test). `src/task-shape.ts` holds the one validator (`checkTaskBody`) and the one renderer (`taskMarkdown`): the wave log stores the body, the coder, the reviewer and every view get its rendering. A task (`tasks.start` or a wave's task spec) takes an optional `role`, `coder` (default) or `documenter` (documentation, prompts, skills, any pure writing; `TASK_ROLES` in `src/task-shape.ts`): the documenter runs on the coder tiers with its own system prompt, and the views name the task's agent by its role. A coder's first message holds, before its task, the module map part (the task's `facts` whole), then the referenced contract facts, built in its session at the start by `compose` (`src/context-launcher.ts`); `workMap` (`src/repo-map.ts`) renders the part's listing and named files (stale facts marked), a task outside a wave has no facts.

`plans.start {repo, name, branch?}` starts a plan: it creates the memory store `<repository's dir name>/<name>` with `run` (the names `map` and `brainstorm` are refused), the central branch (default `name`) off the branch checked out in the caller's cwd (its target, where the plan lands) with its worktree (`agent-worktree` when on PATH), and records repository, branch, worktree and target in the store's `run/plan.md`, the plan's only record. It is refused when the store or the branch exists. Deploy order for a format change: push the branch, deploy, restart every process that writes the converted files (pi-hosts, supervisor sessions), run the one-time scripts, delete the scripts in a commit. A `waves.start` with that `plan` targets the central branch (`src/feature-plans.ts`).

The plan file holds what the user asked for, once per plan. The supervisor writes it with `plans.write {plan, goals}`, always whole: a goal has an `id`, a `title` and bullets (`today`, `requirements`, `constraints`) and may hold written tasks (`tasks`, as the tasks of `waves.start`). Every write is kept as a version in the plan's store (`run/plan-file.jsonl`, `src/plan-file.ts`); the answer names what changed per goal with its `old` and `new`. The factory never writes into the requirements.

A change can be held back: `plans.write` with `pending: true` buffers the whole list as a pending version (`goals` is the list as it shall be once applied); no planner turn starts, no wave is declared, no orchestrator wakes. `plans.pending {plan}` shows the pending changes, the old and the new goal each. `plans.flush {plan}` applies all of them as one change and then advances the plan as a write does; nothing pending is not an error. A `plans.write` without `pending` is refused while changes are pending. Only `plans.flush` applies them: a planner turn and a wave declaration work on the last applied version.

A plan with a plan file runs by itself: `plans.start`, then `plans.write`. The first write starts the planner, which forms the waves of the plan as the execution plan; the factory declares each wave once it can start, and the plan lands once it is settled. The supervisor declares no wave of such a plan by hand; it changes the plan file, the order of the waves not started (`plans.arrange`) or the tasks of a declared wave.

The execution plan (`src/execution-plan.ts`, its only reader and writer) lives in `run/execution-plan.jsonl` of the plan's store, one version per line, the last one current, each with `at`, `by` (`planner` or `supervisor`) and `architect` (whether it asks for an architect turn, see below). An entry holds a wave: `tag`, `title`, the `goals` it serves, its `scope` (what of its goals it builds), `after` (tags of the plan's waves it comes after), `reading` (map paths its orchestrator starts from), `tasks` (keys of written tasks of the plan file, placed as they are, or, when not orchestrated, tasks written into the entry in the structured shape), `orchestrated` (false: the wave is its tasks, without an orchestrator) and `thinking` (its orchestrator's level, `low`, `medium` or `high`; absent: medium). An entry is started once a wave of the plan carries its tag; a started entry never changes again. Waves not started exist only as entries: a write replaces all of them, keeps the started ones first, and is refused whole when an entry breaks a rule (an unknown goal or task, a task placed twice or nowhere, a cycle, a started tag). An entry is declared (`waves.start` with `goal` and its written tasks, or only its tasks when not orchestrated) when every wave it comes after has merged its tasks, or at once when its remaining waits are all declared waves that provide a contract it consumes (per the newest done architect turn): it then starts them as `mergeOnly` (it orchestrates at once, its tasks start once they merged their tasks); its goal text is its scope and the goals it serves. One behind a cancelled wave waits until the execution plan changes. A declaration that fails leaves the entry planned and is tried again (`src/feature-planner.ts`).

The planner forms the execution plan: a model role (`roles.planner`, `small` by default) on the plan's repository. Every turn is a fresh Pi session on the short cache, in a pi-slot checked out at the central branch's tip, with its records under `planners/` in the factory home (`src/planner.ts`, `src/planner-runner.ts`). Its brief holds the map (`mapPart`: over `maxMapChars` the listing with stale counts), the plan document of `plans.get`, what each started wave was given, why it gets the turn (the goals changed before and after, the milestone that ended, or that it was asked) and the plan's scouts. Its tools are read-only plus `scout`, `map_read`, `map_move`, `map_retire` and `plan_done {waves, returns?}`, which stores the waves not started as the execution plan (`returns` names a started wave and its changed requirement, see below) and ends the turn (an invalid plan is the tool's error and the turn goes on). It curates the map before it cuts (merges files on one subject, retires facts that no longer hold, scouts the stale facts its plan needs) and sets each orchestrator's thinking level. It writes the tasks of a wave without an orchestrator only when each can be stated completely from the requirements and the map, no task of any other wave; it writes no contract and changes no file. It gets a turn when the plan file changed since its last turn, when a milestone of the plan ended (every wave of a tag prefix final, one merged), and on `plans.arrange {plan}`; a trigger during a turn is taken by the next one. A milestone's turn names every milestone ended since the last turn and first sends scouts to rewrite the map facts the plan's commits made stale, one per map file (`rewriteStaleMap` in `src/feature-planner.ts`). A turn that ends without `plan_done`, with a changed worktree or a failing exit is `failed`, one whose runner died is `interrupted`; neither runs again by itself, the supervisor gets an attention notice and runs `plans.arrange`.

The architect writes the contracts between the waves not started (`src/architect.ts`). The planner decides each turn whether it is needed: `plan_done`'s required `architect` is true when waves not started need interfaces between them (or with other plans) that no contract settles, or the turn's plan-file change alters one. The decision is stored on the execution-plan version (`architect`; a version without it reads false, `plans.arrange` writes false); a version asking for it is always appended, also with unchanged waves. While the current version asks for it and no architect turn for that version ended done, nothing of the plan is declared and the plan is not settled. The planner's runner runs the turn right after such a planner turn, before declaring: a model role (`roles.architect`, `big` by default), thinking medium, a fresh Pi session on the short cache in a pi-slot checked out at the central branch's tip. Its brief holds the map (over `maxMapChars`: the files the reading lists of the planned entries name whole, then the listing of the rest), the plan document, and every contract of the plan's store. Its tools are read-only plus `map_read`, `contract_write` (the orchestrator's, creating the store's contract when new; `write_doc` refused) and `architect_done {decisions, waves}`, which names its decisions with their reasons and per entry the contracts it `provides` and `consumes`. Those of the newest done turn are passed as the wave's `contracts` when the entry is declared. A turn that fails (non-zero exit, changed worktree, no `architect_done`) fails the planner's turn with an error starting `the architect`: the hold stays and the supervisor's retry is the planner's (`plans.arrange {plan}`, a new turn that decides again).

`plans.arrange {plan, waves?}` is the supervisor's one action for the order and grouping of the waves not started: with `waves` (entries as above) they replace the execution plan's entries not started and what can start is declared; without it the planner takes a turn now, refused while one runs and invalid without a plan file. It answers the execution plan with each entry's state, the declared tags and the failed declarations.

A `plans.write` changes no started wave: it stores the plan file, declares what can start and starts the planner's turn, which plans the difference as a follow-up wave. Only when a started wave would build something wrong does the planner name the wave and the changed requirement in `plan_done`'s `returns`; the factory then returns that wave to its orchestrator through `waves.update`, with the requirement appended to its goal. The supervisor still changes a running wave on purpose with `waves.update`. A merged wave is never changed; what it lacks the planner plans as a new wave. Hand-declared waves keep their texts. Written tasks are placed in a wave as they are at its declaration and are not synced later: a declared wave's tasks change with `tasks.update`, `waves.add` and `tasks.cancel`.

`plans.get {plan}` reads the plan file with the state computed per goal: the waves serving it, their tasks (title, state, commit, files) and the cost, and `execution`: the execution plan with each entry's state (`planned` or its wave's stage), wave and the tags it waits for. Its document ends with the execution plan. The state is stored nowhere.

`waves.start` and `waves.update` take `goals`, the ids of the goals a wave serves, checked against the plan file. A wave without `goals` works as before.

`plans.finish {plan}` lands a plan once the owner approved it. It is refused while a wave of the plan is not merged or cancelled, and while the central tip is not known green. Before the tip is proven, the decisions of the repository's brainstorm (`src/brainstorm.ts`) are rendered to `DECISIONS.md` (`src/decisions-file.ts`) and committed on the central branch when they changed, so the target carries them. A tip no factory merge produced gets a gate proof (`src/gates-prove.ts`), and the call is refused until that proof passed. The central branch then lands on the plan's target branch with the waves' landing (`src/merge.ts`: rebase onto a moved target, merge gates only when the rebase moved the tip, autostash of a dirty checkout). The store and the central worktree stay.

Every merge into a repository's target (a task outside a wave, a wave without a plan, a plan's landing; not a merge into a wave branch or a plan's central branch) renders the repository's memory store through repo-map's plugin into `.docs/` (`.docs/module-map.md`, `.docs/map/<area>/<subject>.md`; `renderDocs` in `src/feature-render.ts`, called from `mergeWorktree` through the `render` option of `MergeInput`). It runs after the rebase and commits the changed files in one commit before the merge gates, which therefore run on that tree; the gate-skip shortcuts do not apply when a render commit was made. A repository without a memory store renders nothing. The files are for people; agents read the store. This repository's `.repomapignore` holds `.docs/`, so the module map does not list them. A render failure puts `.docs/` back and the merge lands without the render commit; the declaring session gets one attention notice (records under `<factory home>/render-failures/`, the `render` feature).

A plan lands by itself once it is settled: no entry of the execution plan is planned, no planner turn is due and the planner's last turn ended `done` (a plan without a plan file: always). When the last wave of such a plan ends (`landFinishedPlan` in `src/wave-plan.ts`) and at least one merged, the runner calls `plans.finish` (never pushed). A refusal or failure reaches the supervisor as a note of that wave; `plans.finish` can run again after later waves and lands what is new.

`plans.report {plan}` is the read-only numbers for the retro: per wave its stage, cost, wall time by stage, rejections (task, round and the files their findings cite), timeouts, flaky test names, the count of feedback entries, `orchestrator {output, cost, launches}`, `reviewer {launches}` (each distinct recorded launch: tier, model, thinking, in order of first use), `scouts` (every scout of the wave and its tasks with its recorded launch) and `reviews` (how many reviews of the wave ran); per task, pending ones too, its state, cost, rounds, time by state, questions asked, timeouts, flaky names and its recorded `agents`. It is by goal as well: per goal of the plan file its cost and the waves serving it, and per wave the `goals` it serves. A wave serving several goals counts whole in each; the total counts each wave once. `planner {cost, launches}` is the planner's turns and scouts (`architect {cost, launches}` likewise), counted once in the total. It lists the plan's open points (one row each) and counts the closed ones (`points {open, closed}`). It computes them from what `waves.get` and `tasks.get` read and stores nothing (`src/feature-report.ts`). The wave's runner rewrites `run/report.md` of the plan's store whole from state after every step (`writePlanReport`): per wave its orchestrator's launches (tier, model, thinking), output tokens and cost, the review's outcome and its tasks with their state; it is derived and never read back. `plans.report`'s `cache` field gives per role (coder, reviewer, orchestrator, planner, architect, scout) the share of the input tokens of each session's first assistant turn that was read from the cache, summed per role, null without data; it measures whether first contexts share a cached prefix.

A wave is declared with `tasks`, with a `goal` (requirements and constraints only) and a `plan`, or with both: a goal wave that starts with tasks; neither is refused. A goal wave starts (or, queued, starts later) in the stage `orchestrating`: the wave's orchestrator, its own Pi session whose dir is the wave's (`orchestratorHome` in `src/orchestrator.ts`; its process cwd is the pi-slot of its turn, at the wave branch's tip) resumed by every turn of the wave (orchestrating, a coder's question, a ruling, relaying a change; one turn at a time; the sessions of a plan's waves run side by side, each turn in a pi-slot; the short cache, the wave's `thinking` per kind of turn (`TURN_THINKING`: orchestrating the wave's level, an answer, a relay or a ruling on a block at most medium, a ruling on a rejection high), the tier of the role `orchestrator`, `huge` by default), reads the wave's branch in that pi-slot with the reviewer's read-only guard and tools (`src/pi/reviewer-tool.ts`) and starts from its brief (`orchestratingBrief`). Its turn ends with `orchestration_done {summary, decisions}`, recorded as an `orchestrated` event; the wave then builds. A turn that ends without it, with no task in the wave (unless it holds tasks), or with a changed worktree, and a plan document that cannot be read, block the wave (`infra`), and `waves.retry` runs the turn again (`src/orchestrator.ts`, `orchestrate` in `src/wave-build.ts`). A turn never waits or polls: what it cannot do yet rests in the wave's log.

`waves.message {id, text}` is the supervisor's word to the orchestrator of an orchestrated wave, an answer to its `ask_supervisor` or unasked: a `message` event, given at the start of the next turn of the orchestrator on that wave and then recorded as a `told` event. In a building wave it pokes the runner, which gives the orchestrator a relay turn for it at once; a wave that reviews, merges or waits for approval takes no turn, and the message comes back to the supervisor as an attention notice. A changed requirement is `waves.update {goal}`. The notice of the orchestrator's question names `waves.message` and needs an answer only until a message follows it.

`waves.update {id, goal}` replaces the goal of an orchestrated wave; it is refused for a wave declared with tasks, and once the wave is `reviewing`, `merging`, `merged` or `cancelled` (declare a new wave for the requirement; the whole call is refused). A wave that has started returns to `orchestrating` (from `building`, `rejected`, `blocked` or `waiting_approve`) and its runner is poked; a wave that never started keeps its stage and its first turn gets the new goal. The `orchestrate` step runs the orchestrator's turn, and its brief holds the goal now, the goal the orchestrator's last finished turn was given and the wave's tasks with their states: the orchestrator writes the tasks for what was added or changed (`add_task`, `replaces` for a task that no longer fits; `contract_write`) and ends with `orchestration_done`. Tasks keep starting while the turn runs. The `orchestrated` event names the goal its turn was given: a goal changed during the turn keeps the wave `orchestrating` for a turn of its own, and the wave builds, and so reviews, only after a turn on its current goal ended. While the wave is `orchestrating`, its tasks' notices wait as in a first turn.

`waves.update {id, after}` queues a wave none of whose tasks has started after the named waves (tags or ids; `[]`: none); it starts as a wave declared with `after`. It is refused for a wave with a started task, a merged or cancelled wave, an unknown or cancelled name, a cycle, and an order that would let its tasks overlap an open wave's files.

`tasks.update {id | wave and key, title?, after?, model?, request? | change?, contracts?, facts?, tests?}` changes a pending task, each given field replacing that field whole, and answers `{wave, key, changed, told, request?}`. A started task takes only body fields, while its wave is `orchestrating` or `building` and it is not `done`, `cancelled` or `merging`: its coder is sent the parts that changed, each with its old and new text, and the answer's `told` says so.

The orchestrator writes the wave with its own tools (`src/pi/reviewer-tool.ts`): `contract_write {name, op}` adds, updates or retires one fact of a contract of the plan (`write_doc` is refused; a one-document contract stays the supervisor's), created when new, and the wave lists the contract from then on (its `contract` event); `orchestration_done {summary, decisions}` (each decision with its reason, at least one) stores the decisions as a fact `decisions` of the wave's own contract `wave-<tag>`, which holds what only the wave's tasks share; `add_task {key, title, change, files, tests, contracts?, facts?, after?, model?}` is `waves.add` of one task, the wave stays `orchestrating` and its runner starts the task as soon as what it waits for is done, while the orchestrator writes the next; `change_task {key, change?, contracts?, facts?, tests?}` (at least one) is `tasks.update` of a task of its wave (a started one's coder is told the change); `message_task {key, message}` sends a text to the coder of a started task of its wave (`tasks.message`), nothing else; `ask_supervisor {question}` reaches the supervisor as a note, for what the owner wants only; the supervisor answers with `waves.message`. `order_wave {wave?, after, why}` queues a wave of the plan none of whose tasks has started after the named waves (`[]`: none); the supervisor gets a quiet notice with the reason. The tools also hold `map_read`, `map_write` and `map_retire`. A changed contract fact reaches the orchestrator of every open wave listing the contract at its next turn (the `contract` event, counted by a `told` event), never the orchestrator that wrote it; the factory tells no coder of an orchestrated wave, its own included, so the orchestrator passes the change on with `message_task`, `change_task` or `add_task`. While a wave builds, an untold message or contract change gets a relay turn before the wave may review (a failed one blocks the wave, `infra`); once it reviews, merges or waits for approval, the change comes back to the supervisor as a notice.

A task the orchestrator cannot add because a task of an unordered open wave names its files is held: `add_task` adds nothing and records a `held` event (the task's key, the holders' ids), and tells the orchestrator to add what it can and end the turn. The wave's `heldBy` lists the holders (its card shows `orchestration waits`) and the wave builds but does not review. Once every holder is merged, cancelled or removed, its runner returns the wave to `orchestrating`; the orchestrator's brief of that turn shows the stage's detail (the ended waves) and the wave's tasks, and asks for the tasks the wave still lacks. A turn that added no task but holds one does not block the wave.

The factory never changes an orchestrator's context. A session starts from its brief (`brief.md` in the wave's orchestrator directory, written before every orchestrating turn): the plan document of `plans.get` (per goal its state, every wave with its tasks, the execution plan), the wave's contracts with every fact, the names of its own and the store's other contracts, with a plan the facts of the contracts of the waves it comes after that it does not list itself, then its own part: the wave's goal, the wave's tasks with key, state and title whenever it has some (written tasks stay as they are), what runs now with a plan (the free pi-slots and the started tasks of the open waves on its target, with their files) and the plan's scouts with their reports. The map is in the system prompt only, never in the brief; over `maxMapChars` a wave whose execution plan entry has a reading list gets those files whole there first (stale or missing facts marked), then the listing of the rest. The orchestrator writes the tasks that can start now first, the longest first. What a later session needs, the orchestrator leaves in documents: contracts, the map, the decisions of `orchestration_done`.

A coder's question (`factory_ask_supervisor`) in a goal wave goes to the orchestrator session of that task's wave, not the supervisor: the wave's runner gives each open question a turn of the orchestrator (`answerQuestion` in `src/orchestrator.ts`, `answerQuestions` in `src/wave-build.ts`). Its last message reaches the coder through `tasks.message`, recorded as a decision of the wave's session. An orchestrator that passes the question on with `ask_supervisor` (the supervisor answers it with `waves.message`), or gives no answer, leaves a note on the task; the supervisor gets it as an attention notice and answers the coder with `tasks.message`. The coder's own `waiting_answer` notice is held back in such a wave (`pendingNotices` in `src/notify.ts`).

Technical rulings in a goal wave go to its orchestrator too: a task blocked after its rounds (`max_rounds`, its gates or its review), the wave's rejection after its fix tasks, and the wave blocked by its failed suites each get a ruling turn (`ruleOn` in `src/orchestrator.ts`, `ruleOnBlockedTask` and `rule` in `src/wave-build.ts`). It rules with `retry_task {key, message}` (`tasks.retry`, then the message), `add_task` with `replaces: <key>` (`waves.add` puts the new task in the old one's place in every `after`, then the old one is cancelled) or `add_task` for a fix (for failed suites the turn gets the failing tests' names and the path of the output file; its fix task builds, then the wave reviews and runs the suites again); each action goes through the factory tool with the wave's session as origin, so a ruling is recorded as its decision. The turn's end is a `ruling` event; a block or rejection it left as it was then reaches the supervisor as today, and so does every one after two rulings on the same task or on the wave (rejections and failed suites count together; `awaitsRuling` and `awaitsWaveRuling` in `src/waves.ts`). A block by `infra`, `conflict`, a failed gate proof or a merge's gates, and anything in a wave without an orchestrator, goes to the supervisor directly.

What a wave does now is its view's `stages`: every stage active at once, in a fixed order (`queued`, `scouting`, `orchestrating`, `building`, `reviewing`, `merging`), from one table of predicates (`ACTIVE_STAGES` in `src/waves.ts`); a new stage is one entry there, the stored `stage` stays. `scouts` lists the wave's scouts (its reviewer's and its orchestrator's) while one runs or the wave has a goal. `waves.list` also answers `orchestrators`, one per listed orchestrated wave that had a turn: its wave's id, tag and plan, tier, cost, context, output tokens, time, what its running turn works on (`doing`: orchestrating, a ruling or a task's question), and the contracts, tasks and question answers it wrote, all read from its session (`orchestratorView` in `src/wave-views.ts`). A wave's cost holds its own orchestrator session. Every agent's `context` is the input side of its session's last model request (input, cache read and cache write tokens), read like the cost, never stored.

The Pi plugin renders these shapes. In the waves widget (`src/session-widget.ts`) the header and every row share one grid: tree marks, time, context, tier, type, name, description, cost, status; an `Agents` section lists every agent in a sortable table. A wave's orchestrator and reviewer are the first rows under its wave; a wave's facts carry its active stages and its scouts are rows under its tasks; a task with an open question is marked `?`; the header counts no work that needs the supervisor. The wave card (`src/cards.ts`) has the rows `active` and `scouts`. A click on a row with a detail, or `/factory show`, opens it in the framed window (`src/task-detail.ts`); the orchestrator's detail (`orchestratorDetail`) holds the contracts, tasks and questions with answers it wrote.

A wave starts only on a target tip known green: one with a passed or flaky gate proof, or one a wave's merge produced (its `merge_gates` ran); a repository without `merge_gates` is always known green. On any other tip `waves.start` starts the proof itself (or reuses a running one) and the wave is `queued` until it ends, like a wave waits for its predecessor; the proof's runner pokes it. A failing proof blocks the wave (`gates`) with the failing step's output. The proof's flaky test names reach the reviewer with the gate results (`baseProof` in `src/gates-prove.ts`). A tip produced by a merge of a task outside a wave is not recognised and gets a proof.

A coder leaves notes with `factory_note {kind, text, task?}`; its turn goes on. A `handover` names `task`, the key of another task of its wave: appended to that task's `change` (a text task's `request`) while it is pending, sent as a message while it runs or rests, and told to the supervisor as an attention notice (a `note` event with `to`) once it is `done` or `cancelled` (`handOver` in `src/core-plan.ts`). A `left` note (`point`, `text`) is the minors task's: it names a listed finding it does not fix and why; at the merge that finding stays `open` with the reason. A `contract_change` request and a `risk` are kept with the task (`factory-note` entries, `TaskView.notes`) and listed with the wave's tasks' keys in `waves.get` (`notes`) and its card, the merged report included, as open points.

1. `waves.start {repo, tag, title, request, tasks?, goal?, goals?, thinking?, after?, mergeOnly?, plan?, contracts?, overrides?}` cuts the wave's branch off
   the target (the plan's central branch with `plan`, else the branch checked out in the caller's cwd) and pokes the wave's runner (`src/wave-runner.ts`), one process per wave, no Pi session. With `after`
   naming other waves it is `queued` and starts by itself once every one of them has merged its tasks (`reviewing`, `waiting_approve`, `merging` or `merged`): its suites and reviewer may still change it, and a stacked wave is rebased onto the change. Those not yet `merged` are its stack: it starts on a stack commit (`stackCommit`: the target's tip with their branches' own changes merged in; changes that conflict keep it queued and the start is tried again), and `WaveView.stackedOn` names the stack. `mergeOnly` (ids or tags in `after`) names waves it starts without waiting for: it starts on the target's tip, even when they have not merged their tasks, and its orchestrator writes contracts and tasks against theirs; none of its tasks starts until every one of them has merged its tasks. Before its first task its branch is cut again on a stack commit of the waves it comes after not merged (the target's tip when all are; a `recut` event, not while its orchestrator takes a turn), so its coders start on the code they consume. Without a stack it starts on the target's tip as always. Declaring the tag of a cancelled wave again frees its branch: deleted when the target has all of it, else renamed to `<branch>-<first 8 of the cancelled wave's id>`; `waves.remove` leaves a branch another open wave has
2. `building`: the runner starts a task once every task it waits for (`after`, transitively, not yet `done`: its stack) has passed
   its review, on a stack commit (`stackCommit`): the tip of the wave's branch with their reviewed changes merged in; reviewed
   changes that conflict make it wait until its stack is merged. With an empty stack it starts on the tip as always.
   - The task's own change is told from the stack commit by its `baseSha` (`taskBase`): diffs, squash, commit and review hold
     its own change only. No agent is told about the stack.
   - Its approved verdict is held (the task rests `reviewing`) and handed over, so it merges, only once every task it is
     stacked on is `done`. Its merge rebases only its own commits onto the wave's branch (`rebase --onto`); a conflict is a
     conflict round.
   - A cancelled task cancels the tasks stacked on it, with a note to the supervisor; a blocked one does not. The view names
     the stack in the task's `stackedOn`.

   Each task merges into the wave's branch on the type check
   (`gates`, then the optional `task_gates`). Every task's passed round is judged by the wave's reviewer first (one resumed session per
   wave): blocker and major findings start the task's next round, minor ones are only kept. A later round whose
   change has the patch id of an approved one (rebased, or gates fixed with no change) takes that approval unreviewed
3. Once every task is `done` or `cancelled` and their reviews kept minor findings, the runner adds one task
   `fix: the minor findings of <tag>` (key `minors`, small model) with their list (`- [<point id>] <file>[:<line>]: <text>`): it fixes the
   valid ones and names each it skips with `factory_note {kind: "left", point, text}`. At the merge the fixed ones go onto the plan's list as `closed`, the left ones as `open`. Once per wave, so its own minor findings start no other; the repository
   setting `fixMinors: false` switches it off (`addMinorsFix` in `src/wave-build.ts`)
4. `reviewing`, once every task is `done` or `cancelled` and every wave of its stack and every `mergeOnly` wave is `merged` (until then it stays
   `building`, its stage detail naming those waves): a held pi-slot checked out on the wave's branch, the rebase onto the
   target (every commit kept; from a stack commit `rebase --onto` replays only the wave's own commits, and a conflict's
   base is likewise the wave's own change, `taskBase`), `merge_gates` (the suites) once per wave, then the reviewer on how the tasks fit. At any stage, a started wave stacked on a cancelled wave (also a `mergeOnly` one) is cancelled by its runner, with a notice. `waves.retry` of a blocked wave goes back to `building` while such a wave is not merged. A failed
   suite blocks the wave with reason `gates` and stores the command's whole output in `suite-output.log` of the wave's
   directory. Its findings become a `fix:`
   task (the wave builds again); with no fix left (at most three per wave), the wave is `rejected`
5. `merging` (after `waves.approve` with `merge: review`): the merge queue fast-forwards the target, `merge_gates`
   again only when the target moved. With the repository setting `squash` the wave lands as one commit, its task
   commits kept under `refs/factory/waves/<tag>-<id 8>`
6. A rebase conflict adds a task `fix: resolve the conflict ...` (at most two per wave); anything else that stops it
   rests `blocked` with a `reason` (`conflict`, `gates`, `dirty`, `infra`, `review_failed`) and nothing is deleted

The supervisor's loop:

1. Declare the whole plan: with a plan file `plans.write` (the factory declares the waves, see above), else `waves.start` per wave, later waves with `after`; settle shared interfaces in contracts
2. Wait: `tasks.wait {wave}` (or `{tag}`) answers when everything rests or one needs attention; in Pi the notices
   arrive by themselves; `waves.get` shows where the wave's wall time went (`time`: coding, gates, review, merge,
   waiting, total), computed from its log and its tasks' sessions when read; parallel tasks sum, so the parts may exceed the total
3. Decide, from the view's `next:` line: answer a question (`tasks.message`), add tasks (`waves.add`), correct the
   plan (`plans.write`, `plans.arrange`, `tasks.update`, `waves.update`, `contracts.apply`; a new requirement for an orchestrated wave goes into its goal with `waves.update`, or into the plan file, not into tasks the supervisor cuts), `tasks.retry`/`waves.retry` after fixing a cause,
   `waves.approve`, or cancel. Each such action is recorded as a decision (`decisions.list`). Then wait again

## The outside contract

- **Core**: `import { ACTIONS, callAction } from "agent-factory"` (`src/core.ts`). `ACTIONS` maps each name to
  `{summary, params (JSON schema), mutates}`; `callAction(name, params, {cwd?, signal?, env?, origin?})` takes and
  returns plain JSON. A failure throws `FactoryError(code, message)`, `code` one of `invalid`, `not_found`, `busy`,
  `refused`, `failed`. `env` is the environment of every runner the action starts (a host passes one without its
  secrets); `origin` is the calling Pi session. A `repo` param is a path inside the repository, relative to `cwd`; an
  `id` may be a unique prefix. The core imports only Bun and `node:`
- **Actions**: one module per feature (`src/feature-<name>.ts`) registers its actions, views, cards and notices;
  `src/features.ts` lists the features. `factory actions` prints them, `factory actions <name>` one in full
- **CLI** (`src/cli.ts`): `factory <action> [<json params> | -] [--json | --tool]`. stdout gets the agent's text, with `--json`
  the full view; an error goes to stderr as `factory: <code>: <message>`, exit 2 for `invalid`, else 1. Also
  With `--tool` the call goes through `callFactoryTool` (agent-action filter, task-session flag, decision record) and prints one JSON
  document, `{text, result, card}` with exit 0 or `{error}` (the agent's line), exit 2 for `invalid`, else 1. Also
  `factory actions [<name>] [--json]`, `factory --help`, `factory --core-path` (the path of `src/core.ts`) and
  `factory slot -- <command...>` (runs a command holding a test slot). It passes the environment's `PI_SESSION_ID`
  as the `origin` of what it declares (`waves.start`, `tasks.start`), so notices reach that session; a wave declared
  without one is accepted and its card says it reports to nobody
- **MCP** (`src/mcp.ts`): stdio, one tool `factory` with the Pi tool's name, description and schema
  (`src/factory-tool.ts`), `{action, ...params}`; the answer is the agent's text
- **Pi extension** (`src/pi/`): the tools `factory` (answer: the agent's text, `details {result, card}`; each call runs in a child `factory ... --tool` of the checkout the plugin was loaded from, so it always runs the checkout's current code, at about 25 ms per call; the notifier, the waves widget, the task window, the card renderers, the `/factory` commands and the tools' schema and description stay in the session's process, old until a reload), `scout` (not in a coder's session: a coder reads its files and the map, and asks),
  and in task sessions `map_read`, `map_write`, `feedback`, `factory_ask_supervisor` and `factory_note`. In a task's own session the
  `factory` tool (and the MCP server a runner starts) offers only the actions with `mutates: false`. Notices arrive
  in the origin session as `factory-notice` messages with `details {key, card}`. Commands: `/factory init` (a draft
  `factory.yaml`), `/factory models [add|remove|set ...]`, `/factory waves` (the widget's rows: all open, all closed, the default), `/factory show <task id> | orchestrator [wave id] | reviewer <wave id> | planner <plan store>`, and in a
  task's session `/factory start|approve|retry|cancel`
- **`/factory-defaults`** (`src/pi/defaults-command.ts`): for the repository of the session's directory, lists the four tiers with their model and each role with its tier, each marked `factory default` or `repository`. A pick of a tier then a factory model, or of a role then its tier (the coder: the tiers a task may name), is stored through `settings.set` with every other stored setting kept; the entry `factory default` removes the repository's own value. Outside a registered repository it says so
- **Session entries** a task's Pi session holds (`src/state.ts`): `factory-task`, `-round`, `-gate`, `-review`,
  `-merge-intent`, `-merge`, `-state`, `-commit-message`, `-question`
- **Settings** (`settings.get`/`settings.set`, the table `SETTINGS` in `src/settings.ts`): `merge`
  (`auto` | `review`), `maxRounds`, `review`, `models`, `roles`, `preview` (stored for clients),
  `squash`, `fixMinors`, `maxMapChars` (characters of the rendered map the planner and architect get whole; a larger map reaches them as its listing and named files; default 200,000). Tasks and waves take some as `overrides`. A model must be on the factory models list
  (`models.get`/`models.set`)
- **Model tiers**: `models` names four tiers (`mini`, `small`, `big`, `huge`), `roles` the tier each role runs on: `coder`
  (a list: the tiers a task's `model` may name, the last its default), `reviewer`, `orchestrator`, `scout`, `planner`, `architect`. `mini` is no
  role's tier and no wave task's `model` (`WAVE_TIERS`): only the supervisor names it, for a `tasks.start` task and for its own
  scouts (`scouts.start` `tier`: `mini` or `small`; a factory agent's scout takes no tier and runs on `roles.scout`). Both merge per
  name: `defaults.yaml` < the repository's stored settings < overrides; a wave resolves them once at its declaration.
  `roleModel` in `src/settings.ts` is the only place that picks a role's model; a wave task's tier outside `roles.coder` is
  refused. No role names a model id: a stored `models.reviewer` is not read and is dropped at the next `settings.set`.
  Names stored before the rename of the advisor are still read: a stored `roles.advisor` is read as `roles.orchestrator`, and wave logs, advisor directories and execution plans written before it are read in today's names.
- **Environment**: `PI_CODING_AGENT_DIR` (the agent dir, default `~/.pi/agent`), `MEMORY_STORE_ROOT` (default
  `~/.pi/memory_store`), `FACTORY_TEST_JOBS`, and the sizes of the machine-wide
  queues (`src/test-slots.ts`); a taker over the size waits its turn, its task showing `waits for a <queue> slot`:
  - `FACTORY_GATE_SLOTS`: the `gates` step after a coder's turn (one `tsc` takes about 1 GB), default 3 per 16 GB
    of memory rounded, at least 1 (16 GB: 3, 32 GB: 6, 64 GB: 12)
  - `FACTORY_SLOTS`: test runs (the other gate commands and `factory slot -- <cmd>`), default cores / 4 - 1 (at least 1); a run gets
    `FACTORY_TEST_JOBS` = cores / size, so the runs together use every core. A waiting gate run
    (task, wave or proof) is served before a waiting `factory slot` run of an agent; a running one is never interrupted

## `factory.yaml`

Read from a commit of the target branch, never from the coder's tree. Example: `src/factory.template.yaml`.

| Key | What |
|---|---|
| `hooks.after_create` | argv lists run in every worktree the factory makes (install packages here); one launch at a time per repository |
| `hooks.after_merge` | run in the main checkout after a merge that changed a lockfile |
| `hooks.after_land` | argv lists run in order, detached, in the main checkout once `plans.finish` landed a plan (not when it answers `alreadyLanded`); env `FACTORY_REPO`, `FACTORY_BRANCH` (the target), `FACTORY_COMMIT` (the landed commit, which holds the render commit when one was made; the hook still fires once per landing), `FACTORY_PLAN` (the plan store); output in `<factory home>/land-hooks/<id>.log`, the declaring session gets one notice at the end with the exit code and the last 10 lines |
| `gates` | fast checks only (types, lint), after every coder turn and at a wave task's merge (a command also listed in `merge_gates` holds a gates slot at every merge; only gate reviews and proofs (`gates.prove`) use the test slot) |
| `task_gates` | optional, empty by default: extra commands at a wave task's merge into the wave's branch, after `gates`; env `FACTORY_BASE` = the commit its change sits on |
| `merge_gates` | every check and the whole suite(s), once per wave at its review (again at its merge only when the target moved) and at a lone task's merge (default: `gates`); `gates.prove` runs them on a branch |
| `protected` | globs the coder must not change (default `.factory/**`) |
| `preview` | read by clients only |

A gate step that exits 0 passes, 75 means a broken environment (the task blocks), anything else fails. A failed step
runs once more; passing then it is recorded `flaky`. A step that reruns its own failures ends its output with
`gate-reruns: {"flaky": [...], "reran": [...]}` and is not run again. `scripts/changed-tests.ts` is such a step: it
runs the test files a change reaches (`--all`: every one). Every gate runs holding a slot of the machine's gates or test queue
(`src/test-slots.ts`). Role prompts: `.factory/agents/coder.md`, `.factory/agents/reviewer.md`.

The reviewer's standing rules live in its role prompt (`PROMPT_REVIEWER`, a fragment in `src/prompts.ts`): standards and contracts,
edge correctness, test gaps, enumerations that miss a new value, a failing scenario and smallest fix for blockers and
majors. A wave's `request` therefore holds only what is special to the wave. The coder prompt asks for the docs
its change makes stale to be updated.

Every coder, reviewer and scout starts without Pi's context files. Its system prompt and first message are declared per role in `CONTEXTS` (`src/context-launcher.ts`) and built by `compose`; `src/prompts.ts` holds only the fragments. Every launch records its parts (name, source, stable or volatile, estimated tokens, text) and its first request's cache share in `<session dir>/contexts/<session id>.jsonl`; `contexts.get {agent}` answers them by the handle on agent rows (`AgentRow.id`), `TaskView.contextHandles` and `ScoutView.contextHandle`. The system prompt is: the owner's prompt fragments from `~/.agents/prompts/`, the factory's rules for the role, the
repository's role prompt (the reviewer's; the coder's, also a documenter's, is a Pi section; a documenter gets the documenter's factory rules instead of the coder's), then the repository's `AGENTS.md`. Every role
child gets it as the file `system-prompt.md` in its session dir (`--append-system-prompt <path>`), written when the
session starts (or the file is missing) and kept for its life, so a resume or a later map write patches nothing. For
the orchestrator and the wave reviewer it ends with the module map part (`MODULE_MAP_PART`), stale-marked against the wave's base commit: the module map rendered from the repository's store (`readModuleMap`), the live listing of every map file (ordered by last change, oldest first), then the files of the wave's execution-plan `reading` whole; the orchestrator and the scout also get a stale-area section (stale module-map entries and stale facts around their `reading` / `writes` files) to refresh. The composition lives in `src/context-launcher.ts` (`moduleMapInputs`, `mapPart`). The coder and documenter get the same part in the first message, with the task's `facts` as the named files; the fast lane and the scout get it without named files; the task reviewer has none. The planner and architect get the whole rendered map (`mapPart`, "The repository's map"; over `maxMapChars` the named files and the listing). The scout runner writes its brief to `prompt.md` and passes it as `@<path>`, so Pi inlines it whole into the scout's first message.

Every role child's first context runs from the most to the least stable part: the system prompt above; in the first
message or brief the module map part (the orchestrator and the wave reviewer have it in the system prompt instead; the planner and architect the rendered map), then the plan and the contracts, then the agent's own part (its header with paths and ids,
why it gets the turn, its task, the wave's state). Sessions of one role and repository thus carry the same bytes up to
the plan part, so a cache that matches prefixes can reuse them. Inside the parts the order is fixed too, so a part's
bytes depend only on what it holds, not on the order a wave listed it: contracts go by name, the plan's before the wave
contracts, in every first context. The orchestrator's plan part puts the contracts of the waves it comes after before
its own and names its own contract only in its own part. The planner's brainstorm line comes before the map. The
rendered map's order is already fixed (see the map paragraph). Pi's system prompt ends with the session's cwd, which
is the pi-slot folder the agent runs in, so system blocks are not shared byte for byte across agents.

The map is the repository's: the memory store named by the repository's directory, files `map/<area>/<subject>`,
shared by all its plans (the `repo-map` package; the factory's composition is in `src/context-launcher.ts`). A file holds facts about the code with the `file:line` they rest on, never
designs or decisions (those are contracts). A fact ends with the commit it was explored at (`map_write` stamps it) and
is stale when a file it cites changed since (no stamp: stale); the mark is computed whenever a fact is listed or put
into a brief or a coder's first message, never stored. `mapPart` renders the current facts only (`renderMap`) within `maxMapChars`: one section per file in stored order, files by the time of their last change (`memory-store ls` `updated`) oldest first, so a write moves only its own file to the end; `map_read` still lists every file with stale marks. Tools
(`src/pi/map-tools.ts`): scouts `map_read`, `map_write`, `map_retire` on the paths they were started with, and `module_map_write` on any module-map path;
orchestrators `map_read`, `map_write`, `map_retire`, `module_map_write`; coders `map_read`, `map_write`; the planner `map_read`,
`map_move`, `map_retire`. Every role runs on the short cache.

`src/role-settings.ts` is the one place that says, per role (`ROLE_SETTINGS`), the tools the agent sees and its cache retention (long for the orchestrator, short for the others), and, once for all roles, the extension set every factory pi loads (`FACTORY_EXTENSIONS`). A launcher passes `extensionArgs()` and `agentEnv(role)`, never `--tools`. The factory entry `src/pi/factory-agent.ts` makes every other loaded tool invisible to the model and refuses calls to it.

A scout's report has the sections MISSING, DECISIONS, KEY FACTS, FILES and MEMORY. `FILES` lists the files an orchestrator
should read for the concern, most important first, each with one reason.

`scouts.start` takes `writes`, the map paths the scout may write. A plan's scouts are shared: `scouts.start` by a caller with a plan, for a concern a queued or running scout of the plan carries, starts none and answers that scout (`joined`); it stays its starter's. An orchestrator's brief lists the plan's scouts with their reports. The planner's scouts are scouts of the plan (caller kind `plan`, its store); their cost is the planner's, their model `roles.scout`.

## Install

```bash
git clone https://github.com/patrickab/agent-factory
cd agent-factory
bun install
bun link                           # factory and factory-mcp on PATH (bun's global bin dir)
pi install "$PWD"                  # Pi loads the extension from this clone
pi mcp add factory -- factory-mcp  # only for a harness that wants the MCP tool
```

- One copy: the CLI, the MCP server, the runners and the Pi extension all run from the clone. Update with `git pull`; a running session's `factory` tool uses the update at its next call, its notices, widget and tool schema after a reload
- On PATH: `pi`, `git`, `bun`, `sh`, `awk`, `flock`, `sleep`; optional `agent-worktree`, `systemd-run` (each runner in
  a user scope of its own), `memory-store` (agents read contracts with it from their shell)
- Linux only (`flock`, `/proc`)
- The branch checked out where work is started (the target) must hold a committed `factory.yaml`; a detached HEAD is refused (`/factory init` drafts one). Set the factory models first:
  `factory models.set '{"models":["provider/model"]}'`
- Other MCP clients: `{"mcpServers": {"factory": {"command": "factory-mcp"}}}`; tasks still run in Pi
- Optional read-only terminal view: `uv tool install ./tui`, then `factory-tui`
- Desktop alerts: what needs an answer (the notices the supervisor's notifier repeats) for 20 minutes, and again
  for 60, raises one desktop notification each, also with no Pi session alive: no factory process runs while work
  waits, so a systemd user timer runs `factory alerts.check` every 5 minutes. It sends with `notify-send` when that is
  on PATH and a display session exists, else logs once that it cannot; `desktop: false` in `alerts.yaml` switches it
  off. Install: `systemctl --user import-environment DISPLAY WAYLAND_DISPLAY && cp systemd/factory-alerts.* ~/.config/systemd/user/ && systemctl --user enable --now factory-alerts.timer`

The brainstorm is a repository's record of what the user wants, shared by all its sessions: the store `<repository's dir name>/brainstorm` under the memory-store root holds the logs `run/idea.jsonl`, `question.jsonl`, `decision.jsonl`, `plan.jsonl` and `specification.jsonl` (`Log`s of `memory-store`, defined in `src/brainstorm.ts`). Each role has one bundled `brainstorm` tool (`Role.tool`; no per-record tools): the supervisor's in its factory session, with all five logs and the ops add, edit and list (no remove: deleting is the owner's purge through the views); the planner's in its turn, only decisions and specifications, list only. `user`, the human role of the views, has all five with add, edit and purge. A decision answers the questions it names in `closes_questions`: their state becomes `answered` and they stay; the decision's `ideas` name the ideas it bears on, a specification's `ideas` the ideas it realises. Every refs id (`closes_questions`, `ideas`, a question's `idea`) must be a live item of its log, else the write is refused and nothing is written; ids of items purged later are skipped by readers. A changed decision is an edit of it. Every write (the brainstorm tool, `brainstorm.call`) may carry a `reason`, stored on its log line and shown in the turn diff, so an item's history is its lines (`log.since(0)` by id). No item is replaced or hidden by a later stage: an idea stays beside its questions, a question stays when answered, a specification stays beside the decisions until its plan is flushed. `DECISIONS.md` lists the questions each decision answers. The views read the brainstorm with `brainstorm.get {repo}` (every log's last seq and its items, highest priority first, and `tree`: `brainstormTree`, per plan its specifications, their ideas with questions and decisions, then the ideas, questions and decisions outside any specification, and `graph`: the relation graph, `src/brainstorm-graph.ts`) and edit it with `brainstorm.call {repo, record, op, id?, based_on_seq?, data?, reason?}` as `user`; a stale edit is refused with the diff. Neither has a view, so no agent is offered them. The graph has one relation, `from` (a node's parents): over the brainstorm records (their refs links and `from` field), the waves of their plans (from the plan records and the `from` of the goals they serve), wave tasks (from their wave) and standalone tasks started with `from`; `roots` are the nodes without parents. An idea, decision, specification or plan record gets a state from the work it leads to: `landed` (every live wave merged in a landed plan, every standalone task done), `factory` (live work not all landed), `planned` (named in a goal's `from`, itself or a descendant), else `brainstorm`; its cost sums its distinct descendant waves and standalone tasks. A Pi session becomes a factory session only by `brainstorm.open {repo}` (needs the calling session's id; it opens the store and writes the mark `brainstorm-sessions/<session id>.json` under the factory home, so the mark survives reloads, restarts and branches; calling it again changes nothing). From the next turn the session has the supervisor's one `brainstorm` tool `{record, op, id?, based_on_seq?, data?, reason?}` (`Role.tool`, writes carry `by supervisor`), and each user turn (not a custom-message run) gets a `brainstorm-diff` message with the brainstorm's changes since the last one, when there are any; when a turn adds an idea, it lists the live decisions not yet linking to it, so the supervisor links them (an edit of their `ideas` with a reason) or asks the owner. Its details are `{repo, logs: {<record>: {from_seq, to_seq}}, card}`; the last seq per log lives on the session branch, in the latest `brainstorm-diff` entry of the repo, and is 0 for every log before the first (`src/pi/brainstorm-session.ts`, `src/feature-brainstorm.ts`). `brainstorm.flush {repo, plan_name}` writes the specifications of an approved plan (a `plan` item with its `plan_name` and `approved` yes) as the plan file's whole goal list, highest priority first, and advances the plan; it is refused when the plan is not approved, has no specification, has pending plan-file changes or a question of its specifications' ideas is still open (the refusal names them), and has a quiet card view so the supervisor can flush when the owner asks. The factory does the same flush (without advancing, and skipped while changes are pending or such a question is open) before each planner turn.

Placeholders let a role prompt quote a log: `{{<log>.<schema>}}` is replaced by the log's state through that schema, `{{<log>.<schema>.schema}}` by the schema's description, and `{{<log>.<schema>.diff}}` by nothing at build, because its changes reach the agent as a message before each turn instead. The factory fills them only in template text it owns: the system prompt's fragments and the repository's own role prompt, at every role-child launch (`compose` in `src/context-launcher.ts`, called by `runRoleChildOnce` in `src/review.ts`; never in a first message, file part or the map); the rules file, goals, plan text, contracts, map facts, findings and messages are data and may quote a placeholder. A module makes its log available with one `registerLog` call (`memory-store`; the brainstorm registers its five records in `src/brainstorm.ts`), the placeholder name being the record's name. An unknown log, a log without that schema or a malformed placeholder fails at build with `invalid`, naming it, and nothing is filled. What the render placeholders showed and which diffs are wanted travel as a `DiffWatch` in the env `FACTORY_DIFF_WATCH`. Before each user turn of every role child and of the brainstorm supervisor, a `brainstorm-diff` message (`turnDiffMessage`, `src/pi/brainstorm-session.ts`) carries the changes of the watched logs since the last one, or is left out when there are none. The seen seq per log lives only on the session branch, in the latest `brainstorm-diff` entry of the repo, and starts at what the render showed.

## Where state lives

Under `<agent dir>/factory/`:

- `tasks/<id>.json` the record, `.log` the runner's output, `.lock` whoever acts on the task, `.inbox` messages for
  the live runner; `sessions/` the Pi sessions of tasks outside a wave
- `waves/<id>`: a link to the wave's home, `<plan store>/run/waves/<tag>/<id 8>/` (else `homes/<tag>/<id 8>/`),
  which holds `wave.jsonl` (declaration, then one event per line), `reviews/` and `sessions/`; `waves.remove` leaves
  it. Next to the link: `.lock`, `.log.lock`, `.poke`, `.log`
- `repos/<URI-encoded path>.yaml`: a repository's settings, its registration; `models.yaml`: the factory models;
  `alerts.yaml`: `desktop: false` switches desktop alerts off
- `scouts/`, `proofs/`, `decisions/<origin>.jsonl`, `notified.jsonl`, `test-slots/`, `gates-slots/`, `pi-slots/` (the pi-slot pool's state), `cache/sessions/` (only a cache)
- The reviews of tasks outside a wave: `<agent dir>/factory-reviews/`. The merge lock: in the repository's git dir

## Development

- Gates: `bun run types`, `bun scripts/changed-tests.ts` (`--all`); one file: `env bun test <file>`
- `src/` the core (Bun and `node:` only), `src/pi/` what imports Pi's API, tests beside their modules

## Troubleshooting

- A restart of a service that hosts the declaring Pi interrupts the runners it spawned when its stop signals its
  whole process tree: a runner stays the child of the Pi that spawned it, its own systemd scope does not shield it
  from a signal by pid. Signal only pids in the service's own cgroup (or `KillMode=control-group`); `waves.retry`
  and `tasks.retry` resume what was interrupted
