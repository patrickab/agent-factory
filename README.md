# agent-factory

Background coding work for agents. A **task** is one request in its own git worktree and branch: a coder agent (Pi)
works on it in rounds, the repository's gates check every round, and a passed round lands on the target branch. A
**wave** is a planned set of tasks on one branch of its own: each task is reviewed, then how they fit together, and the
wave lands on its target as a whole. Agents and hosts reach the factory through one core (`src/core.ts`): the Pi
extension, and a CLI (`factory`). State is plain files; there is no daemon.

The views (what agents read, what people see): `VIEWS.md`. Every action's parameters and contract: the `help` action (or `factory actions <name>`) answers one in full.

## Concepts

| Term | Meaning |
|---|---|
| **task** | One request, one worktree, one branch, run by a detached runner that drives `pi --mode rpc` |
| **round** | A coder turn, then the gates and the review; a failed round goes back to the coder, up to `maxRounds` |
| **gates** | The commands of the target's `factory.yaml` that must pass on exactly the tree that lands |
| **wave** | Declared tasks on the branch `<target>-<tag with / as ->`, started in the order of their `after`, then reviewed and merged by the wave's runner |
| **tag** | Path segments (`plugin/m1/w1`) grouping tasks and waves; filters match the tag or its prefix + `/` |
| **plan** | A brainstorm plan record and, per repository of its specifications, a memory-store store (`plan`) its waves work by: its contracts and, under `run/`, the plan log and the waves' homes; its specifications are read from the plan record, its points and feedback are brainstorm records |
| **point** | Something a reviewer or coder noted that no round acted on (a minor finding, a `risk` or `contract_change` note, a handover to an ended task), with an id, a kind and a state `open` or `closed`. A plan's list is the `point` records of its brainstorm linked to its plan record (`from`), appended by the factory only when a wave with a plan merges, and it outlives `waves.remove`; `points.close {plan, ids, drop?}` closes points or, with `drop: true`, removes them (`src/feature-points.ts`) |
| **contract** | Facts the tasks of a wave work by (`<plan>/run/contract/<name>/<fact>` or `<plan>/run/contract/<name>.md`); the wave's orchestrator writes them (`contract_write`) and the supervisor changes them (`contracts.apply`, which creates a contract that does not exist yet), a change as its changed parts (the fact's heading, its old and its new text) reaches the orchestrator of every orchestrated wave listing the contract, which tells only the coders it affects, and the started tasks of a wave declared with tasks; `contracts.apply` answers them as `orchestrators`, `notified`, `kept` and `done`. A direct edit of the store is caught by a coder's check before its next turn and reported to every wave listing the contract. A contract another repository consumes names a consumer check: a command that uses the provided entry the way the consumer does (for type exports: a type check without the provider's runtime types); the architect and orchestrator prompts have the providing wave add it to its suite as a `lasting` test, so the provider's merge gates refuse a wave that breaks it |
| **scout** | A read-only `pi` child that answers a concern from the repository's map and the code; it may write the overviews of the directories it was given (`writes`) |
| **rest** | No runner lives and the task waits (`waiting_approve` with `merge: review`, `waiting_answer`, `blocked`), ended (`done`, `cancelled`; a message runs a `done` task outside a wave again) or was interrupted |
| **attention** | A rest that needs the supervisor: a question, a block, a rejection, waiting for approve, an interruption, tasks that can never start |
| **origin** | The Pi session that started a task or declared a wave: its notices go there. A wave of a plan without one (approved outside a supervisor session: the UI, gigachad-bot) and its tasks report to the supervisor sessions of the wave's repository (a session's repository: the primary checkout of its cwd); the first such session that claims a notice delivers it, and with none open the notices wait for the next that opens (`receiver` of `pendingNotices` in `src/notify.ts`, `src/pi/notifier.ts`) |
| **card** | The readable form of an event, for people (`VIEWS.md`) |
| **push** | A landing (`plans.finish`, a lone task's merge) pushes the target to its branch's upstream before `hooks.after_land`; no upstream: skipped and said in the answer; a failed push leaves the landing and is an attention notice; `push: false` in `factory.yaml` opts out (e.g. branches taking merge requests only) |
| **release** | The factory's code as one landed commit with its packages installed, `<factory home>/releases/<commit>/`, published at each landing by `hooks.after_land` (`src/release.ts`); `releases/current` names the newest landed one and only moves forward. The `factory` CLI is the symlink `~/.local/bin/factory` -> `releases/current/src/cli.ts`: a CLI call and pi-host (at its restart) resolve the current release at their start, and every runner keeps the release of the process that started it to its end |

Invariants every step keeps:

- Nothing reaches a target but a commit rebased onto it that passed the gates on exactly that tree; a target only
  fast-forwards. A wave's gates and reviewer see only the committed tree: a dirty worktree blocks it (`dirty`)
- A failed git step never leaves a checkout half merged: a fast-forward (`moveBranch`) or rebase (`rebaseWorktree`) whose
  autostash does not apply back resets the checkout to its commit before the step with its uncommitted changes
  restored, no stash entry left, and fails the step naming the branch, that commit and the conflicting files
  (`CHECKOUT_RESET_EXIT` in `src/merge.ts`); a task's or wave's merge that hits it is `failed`, nothing merged
- Whoever approves a change did not write it: the reviewer judges and may add `fix:` tasks, it never edits. It has a
  shell to read the code before the change (`$FACTORY_BASE`) and run a test; `bash` refuses commands that write,
  and a worktree it changed is put back and its verdict void
- A wave never waits silently: whatever needs the supervisor is a resting stage with a `detail` that says why
- Every notice is sent once per key, also across restarts (`notified.jsonl`). There are no timed reminders and no resend when the origin's session starts; a changed state is a new key. A look's notices start one turn at most, with the last of them, and only when one needs an answer or is marked `startsTurn` (the plan note, the plan-less milestone notice)
- Informational notices (merged or cancelled wave, contract changed, fix tasks started, gates passed, `after_land` hook exit 0, architect done) are one line for the agent: tag, state, cost, open points, `next`; details come through `waves.get` and `plans.report`. Questions, blocks, failures, reviewer notes stay complete, a scout's notice is cut to its RESULT and ANSWERS and names the report file. An informing notice about a state older than the session's last turn arrives folded: one quiet line per plan (count, the waves and tasks, where the details are). The card for people lists the wave's own tasks with their commits
- A merged wave's notice (its card lists the wave's own tasks with their commits) counts what a plan's minors wave fixed and left and the open points instead of listing the findings. A plan wave's milestone-ending merge does not wake the supervisor; a plan-less milestone (every wave of the session under the same tag prefix, the tag without its last segment, merged or cancelled) still does, without listing the milestone's other waves
- A notice starts the supervisor's turn only when
  - a plan is done: the landing note carries the plan card (landing commit, cost and time; per specification its title, repository, cost and tasks with their commits, plus a squashed wave's landing subject; minors fixed and open; summary sections: deviations, owner changes, breaking changes, migrations (the orchestrators' entries plus the `scripts/migrate-*.ts` files the plan's merges added), follow-ups, the orchestrators' decisions (read from the waves' contracts; deduplicated, at most 10 with a count of the rest), frictions by kind, open points; no wave ids or sibling lists)
  - something went wrong: a blocked wave or task, a failed landing, failing gates, a failed hook
  - an agent addresses the supervisor: a question, `waiting_approve`
  - Everything else arrives as one line without a turn. The orchestrator's questions and `plan_failed` carry the wave's state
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

## Preview slots

A pool of warm preview slots lets a coder or reviewer look at the running app of a repository (`src/preview-slots.ts`, one module; the tools `src/pi/preview-tools.ts` and the action `src/feature-previews.ts` only call it).

- **Pool**: 4 slots at 64 GB of memory or more (decimal GB), 2 at 32 GB, else 1; `FACTORY_PREVIEW_SLOTS` overrides. Slot n serves port `8500 + 10n` (8510, 8520, ...; `FACTORY_PREVIEW_PORT_BASE` moves the base) and database `factory_preview_<n>`. A base that would hit 2999, 8001 or 8100-8199 is an error
- **Repository side**: the `preview_slot` key of `factory.yaml` (table below). Its `runner` is started in the slot's worktree with `PREVIEW_PORT` and `PREVIEW_DB` in its environment; it must serve HTTP on `127.0.0.1:$PREVIEW_PORT`, use only that database and run in the foreground (the factory stops its process group). A repository without the key has no previews: a claim is refused
- **Claim and release**: pi tools `preview_claim` and `preview_release`, seen by coders, documenters and the wave reviewer (task and fit pass), not by orchestrator, architect or scouts. A claim serves a snapshot commit of the caller's working tree (uncommitted work included; `preview_slot` is read from that commit) and answers the URL and commit once the port answers HTTP. A second claim switches the held slot to the new state. While every slot is held the claim queues, first in first out
- **Release**: `preview_release`, or automatically when the agent settles (`agent_settled`) or its pi dies (the hold is a pid lock). The runner keeps serving after a release
- **Switch**: the slot's folder is reset to the snapshot, keeping git-ignored files (`node_modules`, `.next`). The runner restarts only when it is dead, the repository or argv changed, or the diff touches `restart_files`; otherwise it keeps serving (hot reload). A runner that exits or does not answer within 5 minutes makes the claim fail with the tail of `runner.log`; the slot is `failed`
- **Browser**: agents look at the preview with `agent_browser` (extension `pi-agent-browser-native`; its web search is hidden)
- **Visual check**: when a task's changed paths match `preview_slot.ui_paths` at the wave's base, its reviewer is told to claim a slot, look at the changed UI before approving and release it; a preview that does not come up is a finding, not a refusal of the verdict
- **State**: `<factory home>/preview-slots/` (`<n>/slot.json`, `<n>/hold`, `<n>/runner.log`, `pool.lock`, `waiting/`); slot states are `PREVIEW_SLOT_STATES`
- **List**: `factory previews.list` (read-only, cheap) answers `{slots, queued}`; each slot has `slot`, `url`, `state` (`starting`, `ready`, `failed`, `idle`: no live runner), `repo`, `commit` (null before any claim) and `holder` (`{task, role}`, null when free; `task` is the wave id for a wave reviewer's pass). Fields only grow; clients ignore unknown ones

## How a task runs

1. `tasks.start` spawns the runner (`src/runner.ts`), which takes a pi-slot (see above): a checkout of the task's branch
   (`launchTask` created it at the base); `hooks.after_create` runs there only when the packages do not match the checkout
2. The runner drives the slot's warm pi with `/factory start`; the extension (`src/pi/index.ts`) records
   the task and every step as `factory-*` session entries: the task's truth
3. After each coder turn: `gates`, the protected-path check, the test check, the map check and, with `review` on, the reviewer. A wave's
   task whose change lacks a test file it names goes back to its coder unreviewed (trigger `tests`, `runRound` in
   `src/pipeline.ts`). The map check (trigger `map`, `src/map-gaps.ts`) returns a task once: with
   the code files of its change that have no header comment and the directory overviews its change made stale (see The
   map); a later round of the same task passes it whatever it finds, the reviewer judges headers. A problem goes back
   to the coder as the next round; out of rounds the task is `blocked`
   - A conflict with the target is no fault of the task's code: its round is not charged against `maxRounds`; after
     2 conflict rounds in a row (`CONFLICT_TASKS`, the wave's bound too) the next conflict blocks it, reason `conflict`
   - A wave task merges into the wave's branch on `gates` (the type check) plus the repository's `task_gates`
     (this repository's runs the tests the change reaches, `scripts/changed-tests.ts`). A merge gate that fails runs the
     files that failed alone too (the gate's `gate-reruns` trailer) once more on the task's base, `FACTORY_TESTS` naming them. Failing there too, the failure
     is the base's: the task waits uncharged in `waiting_approve`, `base is red: <files>`, and once nothing else runs the
     wave blocks `infra` naming them. A later merge into the wave's branch, or `waves.retry`, merges the task again
4. A passed round is squashed into one commit (its message: a conventional title, else one the coder is asked for, its subject then becoming the task's title),
   rebased onto the target and merged through the merge queue (fast-forward), or waits in
   `waiting_approve` with `merge: review`. A wave task's and a fast-lane task's merge runs `gates` and `task_gates`; a lone standard task's merge runs `merge_gates`
   - A wave's merge first commits the removal of the files of its tasks' `acceptance` tests that its branch
     added (`deleteAcceptanceTests` in `src/merge.ts`), then runs the merge gates: the landed tree is the gated tree; lasting tests stay
5. The runner ends when the task rests. `tasks.approve`, `tasks.retry`, `tasks.cancel` and `tasks.message` to a
   resting task start a runner for one command; a live runner gets `tasks.message` through the task's inbox. `tasks.cancel` of a wave's pending task (no runner yet; named by its declared id) drops it and removes its key from the `after` of the wave's other tasks in one append, so they are not stranded; the wave is refused once final
6. A coder may ask the supervisor (`factory_ask_supervisor`): the task rests `waiting_answer`, and the next
   `tasks.message` is the answer within the same round. A message to a `done` task outside a wave runs it again in
   the same session: its worktree (made again off the target's tip when it is gone) gets new rounds that merge as a new
   commit, and the task ends `done` again. A `done` task of a wave takes no message: more work goes to `waves.add`

**The fast lane.** `tasks.start {lane: "fast", role, tier, thinking, ...}` runs one agent of the role with a reduced system
prompt (the `fastSystem` of the coder's and documenter's `CONTEXTS` entries in `src/context-launcher.ts`, chosen by the `lane` input of `compose`) and, in its first message, the map of its directories (`taskMap`; a task without `files` gets the root's, see The map). It has no review and runs no gates or tests in its rounds: as soon as the agent ends, the change merges onto
the branch checked out where `tasks.start` ran, through the merge path of a lone task: rebased onto the target's tip in
the merge queue, `gates` plus `task_gates` (in this repository the tests the change reaches, env `FACTORY_BASE`) run on exactly that tree,
and the target fast-forwards only when they pass. Fast-lane tasks build side by side; only their merges queue, each
rebased onto the one before. A red merge gate is rerun on the task's base; red there too, the task rests `waiting_approve` (reason `BASE_RED`), uncharged, and `tasks.approve` merges it again. Otherwise a conflict or a red gate resumes the same session as the next round, whose fix merges the
same way; out of rounds the task blocks (`max_rounds: gates`, the supervisor's notice). `tier` and `thinking` are chosen per call, on any
`tasks.start`; the lane lives only in the task's `Settings` (`TASK_LANES` in `src/task-shape.ts`). A `tasks.start` tier
is one of its role's (`TASK_TIERS` in `src/settings.ts`), mini, small or big for `coder` and `documenter` alike,
whatever `roles.coder` lists; any other is refused naming the role's tiers.

## How a wave runs

Titles of a wave and of its tasks are conventional commit subjects (`type(scope): text` or `type: text`): `waves.start`, `waves.add`, `waves.update`, `tasks.start` and `tasks.update` refuse any other, so a squashed task commits under its own title and the coder is not asked for one. Tasks the factory adds itself (conflict and fix tasks) are titled `fix: ...`.

A wave task may name the files it changes: `files`, repository paths, a directory ending in `/`. Two entries overlap when they are equal or one directory holds the other. `waves.start` and `waves.add` refuse two tasks of the wave with overlapping files where neither waits for the other through `after` (transitively); the refusal names both tasks and the path. A task without `files` is not checked (`checkFileOverlaps` in `src/wave-tasks.ts`).

A wave's task is one text (`request`) or fields: `change`, `contracts` as `{name, fact?}` and `tests` as a list of `{file, kind, proves}` with `kind` `acceptance` or `lasting` (empty list: no test). `src/task-shape.ts` holds the one validator (`checkTaskBody`) and the one renderer (`taskMarkdown`): the wave log stores the body, the coder, the reviewer and every view get its rendering. A task (`tasks.start` or a wave's task spec) takes an optional `role`, `coder` (default) or `documenter` (documentation, prompts, skills, any pure writing; `TASK_ROLES` in `src/task-shape.ts`): the documenter runs on the coder tiers with its own system prompt, and the views name the task's agent by its role. A coder's first message holds, before its task, the map of the wave task's `files` (passed as `StartPayload.files`; `taskMap`, see The map), then the referenced contract facts, built in its session at the start by `compose` (`src/context-launcher.ts`); a task without `files` (a task outside a wave) gets the root's.

A plan starts in the brainstorm (`src/feature-brainstorm.ts`, `startApprovedPlan`): once its `plan` record has `approved: yes`, every write of the plan record or of one of its specifications (the user's `brainstorm.call`, the supervisor's brainstorm tool in Pi) runs the approval. It is idempotent and runs under a lock per brainstorm and plan name; a done architect turn and a landed plan store run it again. The user and the supervisor may both approve. It is refused, after the item was written and with nothing created or declared, when the plan has no specification, a question on a specification's ideas is open, a specification links to an id of no live record, a specification title is not a conventional commit title, the specifications it builds on form a cycle, a `repo` is no git repository, the plan name is `map` or `brainstorm`, or a store of that name exists that the plan record does not list. An edit of a specification whose wave is `reviewing`, `merging` or `merged` is refused before it is written (add a new specification instead); a cancelled wave or none is no refusal.

A specification is one wave's goal. Its `repo` names the repository its wave is built in (empty: the brainstorm's own). Per repository the approval creates the plan store `<repository's dir name>/<plan name>` when missing (`createPlanStore` in `src/feature-plans.ts`): the memory store with `run`, the central branch named after the plan off the branch checked out in the repository's primary checkout (its target, where the plan lands), the branch's worktree (`agent-worktree` when on PATH) and the plan log `run/plan.jsonl` with its `declared` event: `repo`, `planName`, `branch`, `worktree`, `target`, `brainstormRepo` (the repository whose brainstorm holds the plan record; `planRecordOf` finds the record by the store's plan name) and `origin`. The log's fold `run/plan-state.json` (`src/plan-state.ts`) is what every reader of a plan reads. The store is added to the plan record's `factory_plans`, which only the approval writes. A `waves.start` with that `plan` targets the central branch. Before a plan wave's declaration proof (a wave without `after`), every `waves.retry` of a plan's wave and the landing's proof, the plan's target is brought into its central branch (one function in `src/feature-plans.ts`): up to date is a no-op, a central branch with no commits of its own fast-forwards, else a merge commit (parents: central, target) keeps the reviewed commits. The branch moves through the merge step's guarded move, so it is safe against waves merging at the same time; no running task's worktree changes. A conflict refuses the declaration, blocks a retried wave `conflict` (from `blocked` or `interrupted`; merge by hand, then `waves.retry`) or, at a landing, declares the plan's fix wave (see `plans.finish`). The `waves.retry` and `plans.finish` answers carry `commit`, the one they check. A format change's one-time scripts run when its landing's release is published, before that release becomes current (the Formats rule of `AGENTS.md`); a later commit deletes them.

A plan's specifications are read from its brainstorm plan record whenever needed, never copied into the plan store (`planSpecifications` in `src/feature-plans.ts`): those whose `plan_name` is the plan's name and whose `repo` resolves to the plan store's repository, in brainstorm order, each with its `id`, `title`, `repo`, `today`, `requirements`, `constraints` and `from`. A plan store without a plan record is `not_found`. A wave's `goal` is one specification rendered by `specificationMarkdown`. The factory never writes into the requirements.

A specification builds on the specifications of the same plan its `from` names. Each specification gets one wave, declared once (a wave of its plan store listing its id in `specifications`, in any stage, cancelled too, counts): tag `<plan name>/<spec id>`, the specification's title, `specifications: [id]`, its `specificationMarkdown` as `goal` (no `request`), thinking `high`, and its orchestrator orchestrates it at once. The specification stays the source of its wave's goal: on every approval an open wave whose goal or title differs is updated through `waves.update` (a started wave returns to `orchestrating`; waves in `reviewing` or `merging` are skipped), and the answer reports `declared`, `updated` and `waiting`. It waits until every specification it builds on has a wave; one in the same repository becomes its `after`, one in another repository must have merged and its store landed (`isPlanLanded`) first. All other waves run side by side. The approval repeats its pass until one declares nothing, so dependents of a wave declared in the same call follow at once. A newly declared wave also gets a quiet `plan` note to the supervisor naming the specifications of the same plan and repository that have a wave and no builds-on path to or from its own (directly or through other specifications, either direction): their waves may change the same code side by side. Each pair is named once, at the later declaration, so a repeated approval does not repeat it.

The architect writes the contracts between a store's specifications (`src/architect.ts`, `src/architect-runner.ts`), only when the plan record has `architect: yes` (default `no`) and until its first done turn (`architectPending`). Until then the approval declares no wave of that store and starts the architect's detached runner instead (`startArchitect`, a pid lock per store; records under `architects/<store>` in the factory home). It is a model role (`roles.architect`, `big` by default), thinking medium, one fresh Pi session on the short cache in a pi-slot checked out at the central branch's tip. Its brief holds the map of the plan document (`goalMap`, see The map), the plan document and every contract of the store. Its tools are read-only plus `map_read`, `contract_write` (the orchestrator's, creating the store's contract when new; `write_doc` refused) and `architect_done {decisions, specifications}`, which names its decisions with their reasons and per specification the contracts it `provides` and `consumes`; they are passed as the wave's `contracts` at its declaration. After a done turn the runner runs the approval. A failed turn (non-zero exit, changed worktree, no `architect_done`) ends the runner and tells the session that caused it; the next write of the plan record or a specification starts it again.

`plans.get {plan}` answers the plan's specifications with the state computed per specification (its cost and the tags of the waves serving it) and every wave of the plan once (its `specifications`, cost and tasks: title, state, commit, files). The specifications' state is stored nowhere. The plan's own stage (`open`, `landed` with its commit and target, or `landing_failed` with its reason) and its minors waves come from `run/plan-state.json`.

`waves.start` and `waves.update` take `specifications`, the ids of the plan's specifications a wave serves, checked against the plan record (`requireSpecifications`: `invalid`, naming the unknown ids and the plan's specification ids). A wave without `specifications` serves none.

`plans.finish {plan}` lands a plan store. It is refused while a wave of the plan is not merged or cancelled, and with `landing_failed` recorded (so the automatic landing tries once per plan end) while a specification of the store's repository has no merged wave: merge a wave serving it or remove it from the plan. A tip no factory merge produced gets a gate proof (`src/gates-prove.ts`), started without an origin (its failure is the fix wave's, never a supervisor notice); while it runs the call answers `{plan, branch, target, commit, proof}`, and when it ends, passed or failed, the proof's runner pokes an ended wave of each plan whose central branch it proved, whose runner calls `plans.finish` again. The central branch then lands on the plan's target branch with the waves' landing (`src/merge.ts`: rebase onto a moved target, merge gates only when the rebase moved the tip; a checkout of the target whose uncommitted changes do not apply back is reset and the landing fails, see the invariants). Every fresh landing, by the runner or by hand, notes the plan's card (`plan`) on the plan's wave that ended last and runs the approval again (`startApprovedPlan`), so specifications that waited on the store get their wave; a failure of that pass is a `plan_failed` note. The store and the central worktree stay. The landing records `landed` or `landing_failed` in the plan log (`src/plan-state.ts`); `isPlanLanded` is false again once a wave is declared after `landed.at`, and the plan lands once per plan end, checked against those times.

A stop of the landing becomes a fix wave of the plan instead of a failure (`declareFixWave` in `src/feature-plans.ts`): tag `<plan name>/fix-<n>` (n = 1 + the plan's waves tagged `<plan name>/fix-`), declared through `waves.start` with the plan's repository and plan, no goal (no orchestrator), a `request` for its reviewer, `after` the plan's merged wave that ended last (so no sync and no gate proof: it starts on the central branch's tip) and one task `fix` titled `fix: <the stop>` whose request names what to fix. The stops:

- **conflict**: merging the target into the central branch conflicts (the sync, or the landing's rebase onto a target that moved since). The central branch first moves (guarded `moveBranch`) to the target merged in with the conflict markers left, parents [central, target]; the request lists the files with markers and what each side changed
- **stash**: the plan's worktree holds uncommitted changes that do not apply on the synced tip. They are kept as a commit under `refs/factory/plans/<plan name>/worktree-<n>`, the worktree is reset clean and synced again, then the central branch moves to those changes merged onto the synced tip, markers left; the request names the ref and the files. Nothing of the changes is lost
- **proof**: the latest ended gate proof of the tip failed and no proof of it passes or runs, or a merge gate of the landing failed. The central branch stays; the request names the failing step, its output's tail and the full log's path

The landing then records `landing_failed`, its reason naming the fix wave's tag, and `plans.finish` answers `{plan, branch, target, commit, fixWave: {id, tag}}` without an error, so nothing reaches the supervisor while the fix runs. The fix wave reports to the landing caller's origin (none for the runner's landing: the supervisor sessions of the plan's repository, see origin); a fix that blocks reaches the supervisor through that wave's own wave and task notices. Once the fix wave is final, the plan's end runs the landing again (`landFinishedPlan`). Past `PLAN_FIX_WAVES` (3) fix waves of a plan, or with no merged wave to start after, a stop fails the landing: `landing_failed`, the error, and the runner's `plan_failed` note.

A plan store lands by itself once every wave of it is final, at least one merged and every specification of its repository has a merged wave (`landFinishedPlan` in `src/wave-plan.ts`; otherwise `plans.finish` refuses as above and the supervisor gets one `plan_failed` note): the runner of the last wave calls `plans.finish` (never pushed), whose landing notes the plan card (as described above: landing commit, cost, time, specifications, minors, summary sections) and runs the approval. A landing that waits for its proof or declared a fix wave notes nothing; the proof's poke, or the fix wave's end, runs the step again. A refusal or failure reaches the supervisor as a note of that wave; `plans.finish` can run again after later waves and lands what is new.

What a plan gives back lives in its brainstorm, linked to the plan record by `from`: `point` records (open points: a wave's minor findings, notes, handovers; closed with `points.close`) and `feedback` records (the feedback tool's, of tasks with a plan). An orchestrator's `orchestration_done` decisions go only to its wave contract's `decisions` fact (`decisionsFactText` in `src/contracts.ts`), which the plan card's `decisions` section reads.

`plans.report {plan}` is the read-only numbers for the retro: per wave its stage, cost, wall time by stage, rejections (task, round and the files their findings cite), timeouts, flaky test names, the count of feedback entries, `orchestrator {output, cost, launches}`, `reviewer {launches}` (each distinct recorded launch: tier, model, thinking, in order of first use), `scouts` (every scout of the wave and its tasks with its recorded launch) and `reviews` (how many reviews of the wave ran); per task, pending ones too, its state, cost, rounds, time by state, questions asked, timeouts, flaky names and its recorded `agents`. It is by specification as well: per specification of the plan its cost and the waves serving it, and per wave the `specifications` it serves. A wave serving several specifications counts whole in each; the total counts each wave once. `architect {cost, launches}` is the architect's turns, counted once in the total, and `scouts {cost}` the plan's own scouts. It lists the plan's open points (one row each) and counts the closed ones (`points {open, closed}`). It carries the plan's stage, landing and minors waves from `run/plan-state.json` as well. Its `map` field, absent when the plan's map-use log has no line, counts from that log the overviews delivered (`pagesDelivered`, of them `pagesCurrent`), the writes (`confirms`, `replacements`, `refusedWrites`) and `pagesCited`, the directories delivered or read whose path with a trailing `/` appears in a decision of the plan's waves; `orchestratorReadsBeforeFirstTask` counts per wave the `read` tool calls of its orchestrator session before its first `add_task` (its own `brief.md` left out). A line of the log that cannot be read fails the report naming the file. It computes the rest from what `waves.get` and `tasks.get` read and stores nothing (`src/feature-report.ts`). `run/report.md` of the plan's store is rewritten whole from state (`writePlanReport`) at a wave's merge, after a plan's landing and by `plans.report` (not after every runner step): per wave its orchestrator's launches (tier, model, thinking), output tokens and cost, the review's outcome and its tasks with their state, after the map section when there is one; it is derived and never read back. `plans.report`'s `cache` field gives per role (coder, reviewer, orchestrator, architect, scout) the share of the input tokens of each session's first assistant turn that was read from the cache, summed per role, null without data; it measures whether first contexts share a cached prefix.

A wave is declared with `tasks`, with a `goal` (requirements and constraints only) and a `plan`, or with both: a goal wave that starts with tasks; neither is refused. A goal wave starts (or, queued, starts later) in the stage `orchestrating`: the wave's orchestrator, its own Pi session whose dir is the wave's (`orchestratorHome` in `src/orchestrator.ts`; its process cwd is the pi-slot of its turn, at the wave branch's tip) resumed by every turn of the wave (orchestrating, a coder's question, a ruling, relaying a change; one turn at a time; the sessions of a plan's waves run side by side, each turn in a pi-slot; the long cache, the wave's `thinking` per kind of turn (`TURN_THINKING`: orchestrating the wave's level, an answer, a relay or a ruling on a block at most medium, a ruling on a rejection high), the tier of the role `orchestrator`, `huge` by default), reads the wave's branch in that pi-slot with the reviewer's read-only guard and tools (`src/pi/reviewer-tool.ts`) and starts from its brief (`orchestratingBrief`). Its turn ends with `orchestration_done {summary, decisions, deviations?, owner_changes?, breaking?, follow_ups?}` (the last four optional, `follow_ups` at most 2, each restated in full on every call: the last call's values stand), recorded as an `orchestrated` event (the four stored on it); the wave then builds. A turn that ends without it or with a changed worktree, and a plan document that cannot be read, block the wave (`infra`), and `waves.retry` runs the turn again (`src/orchestrator.ts`, `orchestrate` in `src/wave-build.ts`). A turn never waits or polls: what it cannot do yet rests in the wave's log.

An orchestrator that cannot plan a task asks the supervisor with `ask_supervisor`, naming why, and ends its turn with `orchestration_done` (its prompt says so). A turn that ends so while the wave holds no task does not block: its `orchestrated` event is recorded and the wave rests in `orchestrating`, its detail saying it waits for the supervisor's answer (`waves.message`). Its question is the orchestrator's open one, a `note` by the orchestrator on no task that no `message` follows (`openOrchestratorQuestionIndex` in `src/waves.ts`); for a turn that asked none the factory writes that note itself from the turn's summary and deviations, so the supervisor gets the usual question notice. While it is open and the wave holds no task, the runner takes no orchestrator turn and the wave is not `interrupted`, so no notifier retries it (`awaitsOrchestratorAnswer`).

`waves.message {id, text}` is the supervisor's word to the orchestrator of an orchestrated wave, an answer to its `ask_supervisor` or unasked: a `message` event, given at the start of the next turn of the orchestrator on that wave and then recorded as a `told` event. In a building or orchestrating wave it pokes the runner, which gives the orchestrator a turn for it at once (building: a relay turn; orchestrating: the next orchestrating turn, which adds the tasks the wave still lacks); a wave that reviews, merges or waits for approval takes no turn, and the message comes back to the supervisor as an attention notice. A changed requirement is `waves.update {goal}`, or for a specification's wave an edit of the specification. The notice of the orchestrator's question names `waves.message` and needs an answer only until a message follows it.

`waves.update {id, goal}` replaces the goal of an orchestrated wave (for a specification's wave the next write of its plan overwrites it with the specification: edit the specification instead); it is refused for a wave declared with tasks, and once the wave is `reviewing`, `merging`, `merged` or `cancelled` (declare a new wave for the requirement; the whole call is refused). A wave that has started returns to `orchestrating` (from `building` or `blocked`) and its runner is poked; a wave that never started keeps its stage and its first turn gets the new goal. The `orchestrate` step runs the orchestrator's turn, and its brief holds the goal now, the goal the orchestrator's last finished turn was given and the wave's tasks with their states: the orchestrator writes the tasks for what was added or changed (`add_task`, `replaces` for a task that no longer fits; `contract_write`) and ends with `orchestration_done`. Tasks keep starting while the turn runs. The `orchestrated` event names the goal its turn was given: a goal changed during the turn keeps the wave `orchestrating` for a turn of its own, and the wave builds, and so reviews, only after a turn on its current goal ended. While the wave is `orchestrating`, its tasks' notices wait as in a first turn.

`waves.update {id, after}` queues a wave none of whose tasks has started after the named waves (tags or ids; `[]`: none); it starts as a wave declared with `after`. It is refused for a wave with a started task, a merged or cancelled wave, an unknown or cancelled name, and a cycle.

`tasks.update {id | wave and key, title?, after?, model?, request? | change?, contracts?, tests?}` changes a pending task, each given field replacing that field whole, and answers `{wave, key, changed, told, request?}`. A started task takes only body fields, while its wave is `orchestrating` or `building` and it is not `done`, `cancelled` or `merging`: its coder is sent the parts that changed, each with its old and new text, and the answer's `told` says so.

The orchestrator writes the wave with its own tools (`src/pi/reviewer-tool.ts`): `contract_write {name, op}` adds, updates or retires one fact of a contract of the plan (`write_doc` is refused; a one-document contract stays the supervisor's), created when new, and the wave lists the contract from then on (its `contract` event); `orchestration_done {summary, decisions, deviations?, owner_changes?, breaking?, follow_ups?}` (each decision with its reason, at least one) stores the decisions as a fact `decisions` of the wave's own contract `wave-<tag>`, which holds what only the wave's tasks share; `add_task {key, title, change, files, tests, contracts?, after?, model?}` is `waves.add` of one task, the wave stays `orchestrating` and its runner starts the task as soon as what it waits for is done, while the orchestrator writes the next; `change_task {key, change?, contracts?, tests?}` (at least one) is `tasks.update` of a task of its wave (a started one's coder is told the change); `message_task {key, message}` sends a text to the coder of a started task of its wave (`tasks.message`), nothing else; `ask_supervisor {question}` reaches the supervisor as a note, for what the owner wants only; the supervisor answers with `waves.message`. The tools also hold `map_read` and `map_write` (see The map). A changed contract fact reaches the orchestrator of every open wave listing the contract at its next turn (the `contract` event, counted by a `told` event), never the orchestrator that wrote it; the factory tells no coder of an orchestrated wave, its own included, so the orchestrator passes the change on with `message_task`, `change_task` or `add_task`. While a wave builds, an untold message or contract change gets a relay turn before the wave may review (a failed one blocks the wave, `infra`); once it reviews, merges or waits for approval, the change comes back to the supervisor as a notice.


The factory never changes an orchestrator's context. A session starts from its brief (`brief.md` in the wave's orchestrator directory, written before every orchestrating turn): the plan document of `plans.get` (per specification its state, every wave with its tasks), the wave's contracts with every fact, the names of its own and the store's other contracts, with a plan the facts of the contracts of the waves it comes after that it does not list itself, then its own part: the wave's goal, the wave's tasks with key, state and title whenever it has some (written tasks stay as they are), what runs now with a plan (the free pi-slots and the started tasks of the open waves on its target, with their files) and the plan's scouts with their reports. The map's root page and module map are in the system prompt; the brief holds only the pages of the directories its goal names, after the goal. The orchestrator writes the tasks that can start now first, the longest first. What a later session needs, the orchestrator leaves in documents: contracts, the directories' overviews, the decisions of `orchestration_done`.

A coder's question (`factory_ask_supervisor`) in a goal wave goes to the orchestrator session of that task's wave, not the supervisor: the wave's runner gives each open question a turn of the orchestrator (`answerQuestion` in `src/orchestrator.ts`, `answerQuestions` in `src/wave-build.ts`). Its last message reaches the coder through `tasks.message`, recorded as a decision of the wave's session. An orchestrator that passes the question on with `ask_supervisor` (the supervisor answers it with `waves.message`), or gives no answer, leaves a note on the task; the supervisor gets it as an attention notice and answers the coder with `tasks.message`. The coder's own `waiting_answer` notice is held back in such a wave (`pendingNotices` in `src/notify.ts`).

Technical rulings in a goal wave go to its orchestrator too: a task blocked after its rounds (`max_rounds`, its gates or its review), the wave's rejection after its fix tasks, and the wave blocked by its failed suites each get a ruling turn (`ruleOn` in `src/orchestrator.ts`, `ruleOnBlockedTask` and `rule` in `src/wave-build.ts`). It rules with `retry_task {key, message}` (`tasks.retry`, then the message), `add_task` with `replaces: <key>` (`waves.add` puts the new task in the old one's place in every `after`, then the old one is cancelled) or `add_task` for a fix (for failed suites the turn gets the failing tests' names and the path of the output file; its fix task builds, then the wave reviews and runs the suites again); each action goes through the factory tool with the wave's session as origin, so a ruling is recorded as its decision. Every ruling turn is asked to end with `orchestration_done` as well, and `rule` records it as an `orchestrated` event (with the goal the turn was given) before the `ruling` event, so the last `orchestrated` event, the closing the plan summary reads, also covers the fix tasks a ruling added. The turn's end is a `ruling` event; a block or rejection it left as it was then reaches the supervisor as today, and so does every one after two rulings on the same task or on the wave (rejections and failed suites count together; `awaitsRuling` and `awaitsWaveRuling` in `src/waves.ts`). A block by `infra`, `conflict`, a failed gate proof or a merge's gates, and anything in a wave without an orchestrator, goes to the supervisor directly.

What a wave does now is its view's `stages`: every stage active at once, in a fixed order (`queued`, `scouting`, `orchestrating`, `building`, `reviewing`, `merging`), from one table of predicates (`ACTIVE_STAGES` in `src/waves.ts`); a new stage is one entry there, the stored `stage` stays. `scouts` lists the wave's scouts (its reviewer's and its orchestrator's) while one runs or the wave has a goal. `waves.list` lists the open waves and those ended within 24 hours; `all: true` the whole history, `id` and `plan` (every wave of that plan) target waves of any age, `tag` narrows; the index drops ended waves after 24 hours. It also answers `orchestrators`, one per listed orchestrated wave that had a turn: its wave's id, tag and plan, tier, cost, context, output tokens, time, what its running turn works on (`doing`: orchestrating, a ruling or a task's question), and the contracts, tasks and question answers it wrote, all read from its session (`orchestratorView` in `src/wave-views.ts`). A wave's cost holds its own orchestrator session. Every agent's `context` is the input side of its session's last model request (input, cache read and cache write tokens), read like the cost, never stored.

The Pi plugin renders these shapes. In the waves widget (`src/session-widget.ts`) the header and every row share one grid: tree marks, time, context, tier, type, name, description, cost, status; an `Agents` section lists every agent in a sortable table. A wave's orchestrator and reviewer are the first rows under its wave; a wave's facts carry its active stages and its scouts are rows under its tasks; a task with an open question is marked `?`; the header counts no work that needs the supervisor. The wave card (`src/cards.ts`) has the rows `active` and `scouts`. A click on a row with a detail, or `/factory show`, opens it in the framed window (`src/task-detail.ts`); the orchestrator's detail (`orchestratorDetail`) holds the contracts, tasks and questions with answers it wrote.

A wave starts only on a target tip known green: one with a passed or flaky gate proof, or one a wave's merge produced (its `merge_gates` ran); a repository without `merge_gates` is always known green. On any other tip `waves.start` starts the proof itself (or reuses a running one) and a wave without `after` starts at once: its orchestrator works while the proof runs, but its tasks start only once the proof passed or was flaky (`proofGate`, `startWaveTasks`); until then the wave is `orchestrating` while its orchestrator works, and once the orchestrator is done it rests in `building` with that detail; the proof's runner pokes it. A failing or interrupted proof blocks the wave (`gates`) with the failing step's output; the block is the supervisor's, no orchestrator ruling. After fixing the target, `waves.retry` moves the still empty wave branch to the target's current tip, proves that tip again and records it on the wave (a `proof` event, `reproveWave`), and the wave builds. The proof's flaky test names reach the reviewer with the gate results (`baseProof` in `src/gates-prove.ts`). A tip produced by a merge of a task outside a wave is not recognised and gets a proof.

A coder leaves notes with `factory_note {kind, text, task?}`; its turn goes on. A `handover` names `task`, the key of another task of its wave: appended to that task's `change` (a text task's `request`) while it is pending, sent as a message while it runs or rests, and told to the supervisor as an attention notice (a `note` event with `to`) once it is `done` or `cancelled` (`handOver` in `src/core-plan.ts`). A `left` note (`point`, `text`) is the plan's minors task's: it names a listed point it does not fix and why; at the merge that point stays `open` with the reason. A `contract_change` request and a `risk` are kept with the task (`factory-note` entries, `TaskView.notes`) and listed with the wave's tasks' keys in `waves.get` (`notes`) and its card, the merged report included, as open points.

1. `waves.start {repo, tag, title, request?, tasks?, goal?, specifications?, thinking?, after?, plan?, contracts?, overrides?}` (a `goal` or a `request` is needed; `request` is only an extra instruction for the wave's reviewer, which sees it beside the goal) cuts the wave's branch off
   the target (the plan's central branch with `plan`, else the branch checked out in the caller's cwd) and pokes the wave's runner (`src/wave-runner.ts`), one process per wave, no Pi session. With `after`
   naming other waves it is `queued` and starts by itself once every one of them has merged its tasks (`reviewing`, `merging` or `merged`): its suites and reviewer may still change it, and a stacked wave is rebased onto the change. Those not yet `merged` are its stack: it starts on a stack commit (`stackCommit`: the target's tip with their branches' own changes merged in; changes that conflict keep it queued and the start is tried again), and `WaveView.stackedOn` names the stack. Without a stack it starts on the target's tip as always. Declaring the tag of a cancelled wave again frees its branch: deleted when the target has all of it, else renamed to `<branch>-<first 8 of the cancelled wave's id>`; `waves.remove` leaves a branch another open wave has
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
3. Minor findings start no task in the wave: at its merge they go onto the plan's list as `open` points. Once every
   other wave of a plan ended, the plan's runner declares one wave `<plan name>/minors` (no orchestrator) with one task
   `fix: the minor findings of plan <plan name>` (key `minors`, small model) listing the plan's open minor points
   (`- [<point id>] <file>[:<line>]: <text> (wave <tag>)`): it fixes the valid ones and names each it skips with
   `factory_note {kind: "left", point, text}`. At its merge the left ones stay `open` with the reason, the rest are
   `closed`; the plan lands once that wave is final and never gets a second one. Waves without a plan get none; the
   repository setting `fixMinors: false` switches it off (`landFinishedPlan` in `src/wave-plan.ts`)
4. `reviewing`, once every task is `done` or `cancelled` and every wave of its stack is `merged` (until then it stays
   `building`, its stage detail naming those waves): a held pi-slot checked out on the wave's branch, the rebase onto the
   target (every commit kept; from a stack commit `rebase --onto` replays only the wave's own commits, and a conflict's
   base is likewise the wave's own change, `taskBase`), `merge_gates` (the suites) once per wave, then, only for a wave given two or more tasks (the factory's fix and conflict tasks do not count), the reviewer on how the tasks fit; a wave given fewer goes straight to `merging`. At any stage, a started wave stacked on a cancelled wave is cancelled by its runner, with a notice. `waves.retry` of a blocked wave goes back to `building` while such a wave is not merged. A failed
   suite blocks the wave with reason `gates` and stores the command's whole output in `suite-output.log` of the wave's
   directory. The failing test files its output names are rerun on the wave's base (`failingOnBase` in
   `src/flaky-rerun.ts`); those red there too are the gate's `baseRed`. When every failing file is red on the base, the
   wave blocks with reason `base_red` for the supervisor instead of an orchestrator ruling: fix them on the target, then
   `waves.retry`. A reviewer's findings become a `fix:`
   task (the wave builds again); with no fix left (at most three per wave), the wave rests `blocked` with reason `rejected` and the orchestrator rules
5. `merging`: the merge queue fast-forwards the target, `merge_gates`
   again only when the target moved. With the repository setting `squash` the wave lands as one commit, its task
   commits kept under `refs/factory/waves/<tag>-<id 8>`
6. A rebase conflict adds a task `fix: resolve the conflict ...` (at most two per wave); anything else that stops it
   rests `blocked` with a `reason` (`conflict`, `gates`, `base_red`, `dirty`, `infra`, `review_failed`, `rejected`) and nothing is deleted

The supervisor's loop:

1. Declare the whole plan: approve its brainstorm plan record (the factory declares the waves, see above), else `waves.start` per wave, later waves with `after`; settle shared interfaces in contracts
2. Wait: `tasks.wait {wave}` (or `{tag}`) answers when everything rests or one needs attention; in Pi the notices
   arrive by themselves; `waves.get` shows where the wave's wall time went (`time`: coding, gates, review, merge,
   waiting, total), computed from its log and its tasks' sessions when read; parallel tasks sum, so the parts may exceed the total
3. Decide, from the view's `next:` line: answer a question (`tasks.message`), add tasks (`waves.add`), correct the
   plan (the brainstorm's specifications, `tasks.update`, `waves.update`, `contracts.apply`; a new requirement for an orchestrated wave goes into its goal with `waves.update` (overwritten for a specification's wave: edit the specification) or a new specification, not into tasks the supervisor cuts), `tasks.retry`/`waves.retry` after fixing a cause,
   or cancel. Each such action is recorded as a decision (`decisions.list`). Then wait again

## The outside contract

- **Core**: `import { ACTIONS, callAction } from "agent-factory"` (`src/core.ts`). `ACTIONS` maps each name to
  `{summary, params (JSON schema), mutates}`; `callAction(name, params, {cwd?, signal?, env?, origin?})` takes and
  returns plain JSON. A failure throws `FactoryError(code, message)`, `code` one of `invalid`, `not_found`, `busy`,
  `refused`, `failed`. `env` is the environment of every runner the action starts (a host passes one without its
  secrets); `origin` is the calling Pi session. A `repo` param is a path inside the repository, relative to `cwd`; an
  `id` may be a unique prefix. The core imports only Bun and `node:`
- **Actions**: one module per feature (`src/feature-<name>.ts`) registers its actions, views, cards and notices;
  `src/features.ts` lists the features. Each action's `summary` is its line in the tool schema, its `help` the full text the `help` action (and `factory actions <name>`) answers
- **CLI** (`src/cli.ts`): `factory <action> [<json params> | -] [--json | --tool]`. stdout gets the agent's text, with `--json`
  the full view; an error goes to stderr as `factory: <code>: <message>`, exit 2 for `invalid`, else 1. Also
  With `--tool` the call goes through `callFactoryTool` (the caller role's action list, `agentActions` in `src/factory-tool.ts`; decision record) and prints one JSON
  document, `{text, result, card}` with exit 0 or `{error}` (the agent's line), exit 2 for `invalid`, else 1. Also
  `factory actions [<name>] [--json]`, `factory --help`, `factory --core-path` (the path of `src/core.ts`) and
  `factory slot -- <command...>` (runs a command holding a test slot). It passes the environment's `PI_SESSION_ID`
  as the `origin` of what it declares (`waves.start`, `tasks.start`), so notices reach that session; a wave declared
  without one is accepted: a plan's wave then reports to the supervisor sessions of its repository (see origin), any
  other to nobody, as its card's `origin` row says
- **Pi extension** (`src/pi/`): the tools `factory` (answer: the agent's text, `details {result, card}`; each call runs in a child `factory ... --tool` of the checkout the plugin was loaded from, so it always runs the checkout's current code, at about 25 ms per call; the notifier, the waves widget, the task window, the card renderers, the `/factory` commands and the tools' schema and description stay in the session's process, old until a reload), `scout` (not in a coder's session: a coder reads its files and the map, and asks),
  and in task sessions `map_read`, `map_write`, `feedback`, `factory_ask_supervisor` and `factory_note`. Each role's tools and
  factory actions are declared once, in `roleTools` (`src/context-launcher.ts`): the `factory` tool offers a role only its list
  (coder and documenter: `help`, `tasks.list`, `tasks.get`, `tasks.diff`, `waves.get`; the supervisor: the run-protocol list;
  the repair-marked actions (`ActionSpec.repair`: `waves.start`, `waves.add`, `tasks.update`, `plans.finish`) stay callable and are reached through `help` and the CLI;
  every other action through `help` and `factory <action> '<json params>'` on the CLI).
  The read-only roles (task and wave reviewer, fit pass, orchestrator, architect, scout) get the read tools and `bash`
  behind a guard in code (`src/pi/read-only-bash.ts`): it refuses, naming the rule, output redirection to a file, `tee`
  to a file, `sed -i`/`perl -i`, `rm`, `mv`, `cp`, `mkdir`, `touch`, `chmod`, `ln` and the like, git commands other than
  reads (`status`, `diff`, `log`, `show`, `blame`, `grep`, `ls-files`, `rev-parse`, `branch --list`, `worktree list`, ...),
  package installs and `sudo`, also inside `&&`, pipes, `$(...)`, `bash -c`, `xargs` and `find -exec`; reads, searches,
  tests and type checks run (their caches may be written). Their prompt says the shell is for reading and checking.
  Every agent's failed tool calls (not a bash command's non-zero exit: that is its result) are logged (`src/tool-failures.ts`: the plan's `run/tool-failures.jsonl`, else the factory home's) and `plans.report` lists them per role (`toolFailures`). Notices arrive
  in the origin session as `factory-notice` messages with `details {key, card}`. Commands: `/factory init` (a draft
  `factory.yaml`), `/factory models [add|remove|set ...]`, `/factory waves` (the widget's rows: all open, all closed, the default), `/factory show <task id> | orchestrator [wave id] | reviewer <wave id> | architect <plan store>`, and in a
  task's session `/factory start|approve|retry|cancel`
- **`/factory-defaults`** (`src/pi/defaults-command.ts`): for the repository of the session's directory, lists the four tiers with their model and each role with its tier, each marked `factory default` or `repository`. A pick of a tier then a factory model, or of a role then its tier (the coder: the tiers a task may name), is stored through `settings.set` with every other stored setting kept; the entry `factory default` removes the repository's own value. Outside a registered repository it says so
- **Session entries** a task's Pi session holds (`src/state.ts`): `factory-task`, `-round`, `-gate`, `-review`,
  `-merge-intent`, `-merge`, `-state`, `-commit-message`, `-question`
- **Settings** (`settings.get`/`settings.set`, the table `SETTINGS` in `src/settings.ts`): `merge`
  (`auto` | `review`), `maxRounds`, `review`, `models`, `roles`, `preview` (stored for clients),
  `squash`, `fixMinors`. Tasks and waves take some as `overrides`. A model must be on the factory models list
  (`models.get`/`models.set`)
- **Model tiers**: `models` names four tiers (`mini`, `small`, `big`, `huge`), `roles` the tier each role runs on: `coder`
  (a list: the tiers a task's `model` may name, the last its default), `reviewer`, `orchestrator`, `scout`, `architect`. `mini` is no
  role's tier and no wave task's `model` (`WAVE_TIERS`): only the supervisor names it, for a `tasks.start` task and for its own
  scouts (`scouts.start` `tier`: `mini` or `small`; a factory agent's scout takes no tier and runs on `roles.scout`). Both merge per
  name: `defaults.yaml` < the repository's stored settings < overrides; a wave resolves them once at its declaration.
  `roleModel` in `src/settings.ts` is the only place that picks a role's model; a wave task's tier outside `roles.coder` is
  refused. No role names a model id: a stored `models.reviewer` is not read and is dropped at the next `settings.set`.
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
| `hooks.after_land` | argv lists run in order, detached, in the main checkout once per landing on a target, also across restarts: after `plans.finish` landed a plan (not when it answers `alreadyLanded`) and after a lone task's merge onto its target, never a merge into a wave's or plan's branch; env `FACTORY_REPO`, `FACTORY_BRANCH` (the target), `FACTORY_COMMIT` (the landed commit), `FACTORY_PLAN` (the plan store; unset for a task's merge); output in `<factory home>/land-hooks/<id>.log`, the declaring session gets one notice at the end with the exit code and the last 10 lines. A hook that does not start never undoes the landing: the task still ends `done`, its reason names the landed commit and the cause |
| other `hooks` keys | refused by name |
| `gates` | fast checks only (types, lint), after every coder turn but a fast-lane task's and at a wave or fast-lane task's merge (a command also listed in `merge_gates` holds a gates slot at every merge; only gate reviews and proofs (`gates.prove`) use the test slot) |
| `task_gates` | optional, empty by default: extra commands at a wave task's merge into the wave's branch and at a fast-lane task's merge, after `gates`; env `FACTORY_BASE` = the commit its change sits on |
| `merge_gates` | every check and the whole suite(s), once per wave at its review (again at its merge only when the target moved) and at a lone standard task's merge (default: `gates`); `gates.prove` runs them on a branch |
| `protected` | globs the coder must not change (default `.factory/**`) |
| `preview` | read by clients only (the backend's key; the factory does not read it) |
| `preview_slot` | optional; the repository's previews, absent = none. Read from the snapshot of the claiming caller's working tree, not from the target branch. `runner`: argv started in the slot's worktree (required); `restart_files`: globs whose change in a switch restarts the runner (name lockfiles here: a lockfile change re-copies `node_modules`); `ui_paths`: globs whose change gets a task a visual check by its reviewer |

A gate step that exits 0 passes, 75 means a broken environment (the task blocks), anything else fails. A failed step
runs once more; passing then it is recorded `flaky`. A step that reruns its own failures ends its output with
`gate-reruns: {"flaky": [...], "reran": [...]}` and is not run again. `scripts/changed-tests.ts` is such a step: it
runs the test files a change reaches (`--all`: every one). Every gate runs holding a slot of the machine's gates or test queue
(`src/test-slots.ts`). Role prompts: `.factory/agents/coder.md`, `.factory/agents/reviewer.md`.

The reviewer's standing rules live in its role prompt (`PROMPT_REVIEWER`, a fragment in `src/prompts.ts`): standards and contracts,
edge correctness, test gaps, enumerations that miss a new value, a failing scenario and smallest fix for blockers and
majors. A wave's optional `request` therefore holds only what is special to the wave beyond its goal. The coder prompt asks for the docs
its change makes stale to be updated.

Every coder, reviewer and scout starts without Pi's context files. Its system prompt and first message are declared per role in `CONTEXTS` (`src/context-launcher.ts`) and built by `compose`; `src/prompts.ts` holds only the fragments. Every launch records its parts (name, source, stable or volatile, estimated tokens, text) and its first request's cache share in `<session dir>/contexts/<session id>.jsonl`; `contexts.get {agent}` answers them by the handle on agent rows (`AgentRow.id`), `TaskView.contextHandles` and `ScoutView.contextHandle`. The system prompt is: the owner's prompt fragments from `~/.agents/prompts/`, the factory's rules for the role, the
repository's role prompt (the reviewer's; the coder's, also a documenter's, is a Pi section; a documenter gets the documenter's factory rules instead of the coder's), then the repository's `AGENTS.md`. Every role
child gets it as the file `system-prompt.md` in its session dir (`--append-system-prompt <path>`), written when the
session starts (or the file is missing) and kept for its life, so a resume or a later map write patches nothing. For
the orchestrator it ends with the map of its goal (`goalMap` at the wave's base commit: the root's page and the module map, see below); no other role's system prompt holds a map part. The scout runner writes its brief to `prompt.md` and passes it as `@<path>`, so Pi inlines it whole into the scout's first message.

Every role child's first context runs from the most to the least stable part: the system prompt above; in the first
message or brief the map part (the orchestrator has its root page and module map in the system prompt instead, and the pages its goal names after the goal), then the plan and the contracts, then the agent's own part (its header with paths and ids,
why it gets the turn, its task, the wave's state). Sessions of one role and repository thus carry the same bytes up to
the map part, which holds the directories of their own work, so a cache that matches prefixes can reuse them. Inside the parts the order is fixed too, so a part's
bytes depend only on what it holds, not on the order a wave listed it: contracts go by name, the plan's before the wave
contracts, in every first context. The orchestrator's plan part puts the contracts of the waves it comes after before
its own and names its own contract only in its own part. Pi's system prompt ends with the session's cwd, which
is the pi-slot folder the agent runs in, so system blocks are not shared byte for byte across agents.

The map is the repository's, shared by all its plans and built by the `repo-map` package: one page per directory of
the module tree (the root `""` and every folder of tracked files; tests and `.repomapignore` paths left out), read at a
commit, never from the working tree.

- **Files** describe themselves: the header comment at a file's top, in the repository only. The module map
  (`readModuleMap`) is one line per file, the first line of its header comment, derived at every read
- **Directories** have an overview: markdown, at most 4,000 characters, what the directory is for, how its files and
  child directories connect, what holds across them; never a design or decision (those are contracts and notes).
  Every version is kept with its author and time in the add-only log `overviews.jsonl` of the repository's memory
  store (named by the primary checkout's directory, `repoStoreName`; a scout's `mapStore`)
- **Staleness** is by content, not by commits: an overview is stale when its directory's own files, their header
  comments, its child directories or a child's overview text changed since it was written; a page lists the reasons.
  Nothing renders the map into the repository

What each role's launch context holds (`CONTEXTS`, `taskMap` and `goalMap` in `src/context-launcher.ts`); a map that
cannot be read never fails a launch, its part then names the error:

| Role | Map part | Where |
|---|---|---|
| coder, documenter, fast lane | `taskMap` of the task's `files` (none: the root) | first message, before the contracts |
| wave reviewer, fit pass, task reviewer | `taskMap` of the reviewed diff's paths, at the reviewed tree | first message |
| scout | `taskMap` of its `writes` (none: the root), at its declaration's commit | first message |
| orchestrator | `goalMap` of the wave's goal, at the wave's base | root page and module map at the end of the system prompt; the goal's pages in the brief, after the goal |
| architect | `goalMap` of the plan document | first message, before the plan |

- `taskMap`: each path's directory (a path in a folder the task creates counts for the nearest existing parent), the
  module map narrowed to those directories, and the overview of each of them and of every ancestor up to the root
- `goalMap`: the root's page, the module map within 300 lines (`MAP_TREE_LINE_BUDGET`; a longer one is cut by depth)
  and the page of every directory the goal names: a token holding a `/` that is a directory of the tree, or whose
  dirname is one

Tools (`src/pi/map-tools.ts`, `MAP_TOOLS`):

- `map_read {directory?}`: a directory's page (default the root) as `renderPage` shows it, with the overview's version
- `map_write {directory, base?, text?}`: `base` is the version read (omitted: the page had no overview); `text` replaces
  the overview, no `text` confirms the current one. A `base` that is no longer the latest is refused with the newer
  overview, and nothing is written
- The store, the commit and the author come from the agent's context, never from the model:

| Role | Tools | Author | Commit pages are read at |
|---|---|---|---|
| coder, documenter | `map_read`, `map_write` | role, task id | a snapshot of its worktree at each call (`snapshotCommit`): an overview written over its uncommitted change is current once that content merges |
| orchestrator | `map_read`, `map_write` | `orchestrator`, wave id | its worktree's HEAD (the wave branch) |
| scout | `map_read`, `map_write` (its `writes` only) | `scout`, scout id | its declaration's commit |
| architect | `map_read` | | its worktree's HEAD |
| reviewers | none: their pages are in their first message | | |

The map-use log (`src/map-use.ts`) keeps one line per map delivery (each overview a launch context holds, with its
state `current`, `stale` or `none`), per `map_read` and per `map_write` (`confirm`, `replace` or `refused`), with the
role and session, in `run/map-use.jsonl` of the agent's plan store; an agent without a plan records nothing. Its one
reader is the `map` section of `plans.report`.

`src/role-settings.ts` is the one place that says, per role (`ROLE_SETTINGS`), the tools the agent sees and its cache retention (long for the orchestrator, short for the others), and, once for all roles, the extension set every factory pi loads (`FACTORY_EXTENSIONS`). A launcher passes `extensionArgs()` and `agentEnv(role)`, never `--tools`. The factory entry `src/pi/factory-agent.ts` makes every other loaded tool invisible to the model and refuses calls to it.

A scout's report has the sections RESULT, ANSWERS, MISSING, DECISIONS, KEY FACTS, FILES and MEMORY. `FILES` lists the files an orchestrator
should read for the concern, most important first, each with one reason.

`scouts.start` takes `length`: `brief`, `normal` (default) or `full` (the complete report); it sets the report's budget, and the notice carries RESULT and ANSWERS while the report file holds the rest.

`scouts.start` takes `writes`, optional (default none): the directories whose overview the scout may write (`./` and a trailing `/` stripped, not checked at the start); a `map_write` of any other directory is refused and writes nothing. No factory step starts a scout to keep the map. A plan's scouts are shared: `scouts.start` by a caller with a plan, for a concern a queued or running scout of the plan carries, starts none and answers that scout (`joined`); it stays its starter's. An orchestrator's brief lists the plan's scouts with their reports. Scouts of the plan itself (caller kind `plan`, its store) are counted in the plan's cost, their model `roles.scout`.

## Install

```bash
git clone https://github.com/patrickab/agent-factory
cd agent-factory
bun install
pi install "$PWD"                  # Pi loads the extension from this clone
bun src/release.ts "$PWD" "$(git rev-parse HEAD)"            # the first release
ln -s ~/.pi/agent/factory/releases/current/src/cli.ts ~/.local/bin/factory
```

- The CLI and the runners run from releases (see Concepts), the Pi extension from the clone; each landing publishes the next release. A running session's `factory` tool runs the clone's CLI, so it uses a landing at its next call; its notices, widget and tool schema after a reload
- `memory-store` and `repo-map` come from GitHub pinned by commit (`github:patrickab/<repo>#<sha>`, in `dependencies` and memory-store also in `overrides`): to update a pin, set the new sha in `package.json` and run `bun install`, which rewrites `bun.lock`
- On PATH: `pi`, `git`, `bun`, `sh`, `awk`, `flock`, `sleep`; optional `agent-worktree`, `systemd-run` (each runner in
  a user scope of its own), `memory-store` (agents read contracts with it from their shell)
- Linux only (`flock`, `/proc`)
- The branch checked out where work is started (the target) must hold a committed `factory.yaml`; a detached HEAD is refused (`/factory init` drafts one). Set the factory models first:
  `factory models.set '{"models":["provider/model"]}'`
- Desktop alerts: what needs an answer (the notices the supervisor's notifier repeats) for 20 minutes, and again
  for 60, raises one desktop notification each, also with no Pi session alive: no factory process runs while work
  waits, so a systemd user timer runs `factory alerts.check` every 5 minutes. It sends with `notify-send` when that is
  on PATH and a display session exists, else logs once that it cannot; `desktop: false` in `alerts.yaml` switches it
  off. Install: `systemctl --user import-environment DISPLAY WAYLAND_DISPLAY && cp systemd/factory-alerts.* ~/.config/systemd/user/ && systemctl --user enable --now factory-alerts.timer`

The brainstorm is a repository's record of what the user wants, shared by all its sessions: the store `<repository's dir name>/brainstorm` under the memory-store root holds the logs `run/idea.jsonl`, `question.jsonl`, `decision.jsonl`, `plan.jsonl`, `specification.jsonl`, `point.jsonl` and `feedback.jsonl` (`Log`s of `memory-store`, defined in `src/brainstorm.ts`). Each role has one bundled `brainstorm` tool (`Role.tool`; no per-record tools): the supervisor's in its factory session, with all seven logs and the ops add, edit and list (no remove: deleting is the owner's purge through the views). `user`, the human role of the views, has all seven with add, edit and purge. A decision answers the questions its `from` names: their state becomes `answered` and they stay. Every `from` id must be a live item of a brainstorm log, else the write is refused and nothing is written; ids of items purged later are skipped by readers. A changed decision is an edit of it. Every write (the brainstorm tool, `brainstorm.call`) may carry a `reason`, stored on its log line and shown in the turn diff, so an item's history is its lines (`log.since(0)` by id). No item is replaced or hidden by a later stage: an idea stays beside its questions, a question stays when answered, a specification stays beside the decisions once its plan is approved. A specification's `title` is its wave's conventional commit title, its `repo` the repository its wave is built in (empty: the brainstorm's), and the ids in its `from` naming specifications of the same plan are the ones it builds on. A plan record's `approved: yes` starts the plan (see How a wave runs) and `architect: yes` asks for the architect first; `point` and `feedback` records link to their plan record by `from`. The views read the brainstorm with `brainstorm.get {repo}` (every log's last seq and its items, highest priority first, and `tree`: `brainstormTree`, per plan its specifications, their ideas with questions and decisions, then the ideas, questions and decisions outside any specification, and `graph`: the relation graph, `src/brainstorm-graph.ts`) and edit it with `brainstorm.call {repo, record, op, id?, based_on_seq?, data?, reason?}` as `user`; a stale edit is refused with the diff. Neither has a view, so no agent is offered them. The graph has one relation, `from` (a node's parents): over the brainstorm records (their `from` field), the waves of their plans (from the plan records and the specifications they serve; a plan's factory plans are its own store in the brainstorm's repository, the stores in the plan record's `factory_plans` (any repository; only the approval writes it)), wave tasks (from their wave) and standalone tasks started with `from`; Agents are nodes of kind `agent` (`id` = the `contexts.get` handle) under their plan's plan records (architect, scouts), wave (orchestrator, wave reviewer, scouts) or task (coder, task reviewer, scouts); `state` is the agent's status, `agent` holds `{role, tier, model, thinking, cacheShare, handle}` (recorded launch, first-request cache share) and `cost`/`tokens` `{input, output}` are its own; a plan's, wave's and task's are the sums over the agents below. `roots` are the nodes without parents. Every node has a `status` for its subtree (`parked` for an idea with `parked` yes, `open` with an open question, `building` with live work not all landed, `landed` with all work landed, `planned` with a specification or plan below, else `decided`) and `needsOwner` (an open question or an unapproved plan); roots carry `needsOwnerCount`, the nodes needing the owner in their subtree. An idea, decision, specification or plan record gets a state from the work it leads to: `landed` (every live wave merged in a landed plan, every standalone task done), `factory` (live work not all landed), `planned` (named in a served specification's `from`, itself or a descendant), else `brainstorm`; its cost sums its distinct descendant waves and standalone tasks. A Pi session becomes a factory session only by `brainstorm.open {repo}` (needs the calling session's id; it opens the store and writes the mark `brainstorm-sessions/<session id>.json` under the factory home, so the mark survives reloads, restarts and branches; calling it again changes nothing). From the next turn the session has the supervisor's one `brainstorm` tool `{record, op, id?, based_on_seq?, data?, reason?}` (`Role.tool`, writes carry `by supervisor`), and each user turn (not a custom-message run) gets a `brainstorm-diff` message with the brainstorm's changes since the last one, when there are any; writes by the owner (`user`) and other supervisor sessions are shown verbatim, this session's own writes as one line each (id, op, field names), the factory's writes are one count line per plan. Its details are `{repo, logs: {<record>: {from_seq, to_seq}}, card}`; the last seq per log lives on the session branch, in the latest `brainstorm-diff` entry of the repo, and is 0 for every log before the first (`src/pi/brainstorm-session.ts`, `src/feature-brainstorm.ts`).

## Where state lives

Under `<agent dir>/factory/`:

- Wave logs and the notice log are memory-store `Log`s that append by compare-and-append (`appendWith`, under the log's own lock): `appendWaveEvents` decides its events from the fold at the log's last line, and claiming or releasing a notice is one such append. The factory adds no lock of its own; a wave's `decide` function never appends to the same wave
- `tasks/<id>.json` the record, `.log` the runner's output, `.lock` whoever acts on the task, `.inbox` messages for
  the live runner; `sessions/` the Pi sessions of tasks outside a wave
- `waves/<id>`: a link to the wave's home, `<plan store>/run/waves/<tag>/<id 8>/` (else `homes/<tag>/<id 8>/`),
  which holds `wave.jsonl` (declaration, then one event per line; a memory-store `Log` with a kept fold beside it, the state every reader uses), `reviews/` and `sessions/`; `waves.remove` leaves
  it. `index/<repo>.json` per repository: its waves, open ones null, ended ones when they ended. Next to the link: `.lock` (the runner's), `.changed` (touched after every append; the notifier watches it), `.poke`, `.log`
- `repos/<URI-encoded path>.yaml`: a repository's settings, its registration; `models.yaml`: the factory models;
  `alerts.yaml`: `desktop: false` switches desktop alerts off
- `scouts/`, `proofs/`, `decisions/<origin>.jsonl`, `notified.jsonl`, `test-slots/`, `gates-slots/`, `pi-slots/` (the pi-slot pool's state), `cache/sessions/` (only a cache)
- The reviews of tasks outside a wave: `<agent dir>/factory-reviews/`. The merge lock: in the repository's git dir

## Development

- Gates: `bun run types`, `bun scripts/changed-tests.ts` (`--all`); one file: `env bun test <file>`
- `src/` the core (Bun and `node:` only), `src/pi/` what imports Pi's API, tests beside their modules

### Deploying on this machine

- The `factory` command and the runners run from the current release, the Pi extension from the checkout
  `~/git/agent-factory` (see Install). A landing publishes its release and switches `current` at once, whatever is
  running: open waves, tasks and runners finish on the release they started from
- A process that imports the core by path (gigachad-bot's pi-host) keeps the modules it loaded: restart it after a
  landing so it loads the new current release

## Troubleshooting

- A restart of a service that hosts the declaring Pi interrupts the runners it spawned when its stop signals its
  whole process tree: a runner stays the child of the Pi that spawned it, its own systemd scope does not shield it
  from a signal by pid. Signal only pids in the service's own cgroup (or `KillMode=control-group`); `waves.retry`
  and `tasks.retry` resume what was interrupted
