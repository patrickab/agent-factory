# `src/base`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                         | Description |
| ------------------------------------------------------------ | --- |
| [`card.ts`](base/card.ts.md)                                 | The FactoryCard view model (v1) types and the `card()` builder every factory event uses. |
| [`config.ts`](base/config.ts.md)                             | Parses factory.yaml and role prompts as the task's base commit holds them; runs after_create hooks. |
| [`decision-ask.ts`](base/decision-ask.ts.md)                 | Structured asks to the supervisor (contract decision-ask): the optional params both ask tools add beside `question`… |
| [`dependency-checkouts.ts`](base/dependency-checkouts.ts.md) | Cross-repository dependencies of a plan wave as read-only shared checkouts, linked into every directory where the… |
| [`draft.ts`](base/draft.ts.md)                               | Drafts a factory.yaml from the shipped template, filling gates from factory/gates.sh when present. |
| [`engine.ts`](base/engine.ts.md)                             | The t3 engine of this process, through `harness-bridge/t3` only: no t3 type reaches the factory. |
| [`factory.template.yaml`](base/factory.template.yaml.md)     | The shipped factory.yaml template, commented on hooks, gates, task gates, the review preview and repo settings. |
| [`git.ts`](base/git.ts.md)                                   | Thin git facts over the command runner: snapshots, merge-trees, task bases, diffs, worktree state. |
| [`job.ts`](base/job.ts.md)                                   | Detached job lifecycle (pid lock, start, read state, stop, run) for proofs, land hooks, scouts, architect. |
| [`lock.ts`](base/lock.ts.md)                                 | Pid-lock helpers for runners: re-exports memory-store locks, finds a lock's runner, starts and hands off runners. |
| [`models.ts`](base/models.ts.md)                             | The user-level list of allowed provider/model ids (models.yaml) and the `/factory models` command. |
| [`run-facts.ts`](base/run-facts.ts.md)                       | The recorded run facts (contract run-facts): their types and enumerations, the one writer (`recordRunFact`,… |
| [`run.ts`](base/run.ts.md)                                   | Runs pipeline commands in their own process group with bounded output, timeouts and cancel. |
| [`session-move.ts`](base/session-move.ts.md)                 | Keeps a pi session's cwd stable via a symlink folder repointed at the current pi-slot, rewriting stale paths. |
| [`settings.ts`](base/settings.ts.md)                         | Per-repository settings table, committed-settings read, tier/role model resolution, agent config and factory home paths. |
| [`spawn.ts`](base/spawn.ts.md)                               | Detached spawn of factory runners (optionally in a systemd user scope) with log output, plus stop helpers. |
| [`store-test-kit.ts`](base/store-test-kit.ts.md)             | Test kit: seeds and reads memory stores synchronously in memory-store's on-disk format. |
| [`store.ts`](base/store.ts.md)                               | The one in-process wrapper over the memory-store library: apply, create, read, facts, ls. |
| [`util.ts`](base/util.ts.md)                                 | Shared small helpers: FactoryError, error/text/unit formatters, usage sums, byId lookup, path scrubbing. |

## Imports from

- [`src/`](../src.md)

## Imported by

- [`scripts/`](../scripts.md)
- [`src/`](../src.md)
- [`src/actions/`](actions.md)
- [`src/agents/`](agents.md)
- [`src/notify/`](notify.md)
- [`src/pi/`](pi.md)
- [`src/plan/`](plan.md)
- [`src/pool/`](pool.md)
- [`src/scenarios/`](scenarios.md)
- [`src/stats/`](stats.md)
- [`src/task/`](task.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)
- [`src/workspace/`](workspace.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`FactoryError`](base/util.ts.md#interface-FactoryError) | class | ×78 | ×272 | One sentence with a code (`core.ts` names them). | `src/base/util.ts:31-40` |
| [`errorText`](base/util.ts.md#interface-errorText) | function | ×45 | ×115 |  | `src/base/util.ts:52-54` |
| [`runCommand`](base/run.ts.md#interface-runCommand) | constant | ×44 | ×192 | Runs one command in its own process group, nothing can cancel it. For callers that need no `CommandRunner`. | `src/base/run.ts:156` |
| [`git`](base/git.ts.md#interface-git) | function | ×37 | ×166 | Stdout of `git &lt;args>` in `cwd`, trimmed. Throws with the end of the output when git fails. | `src/base/git.ts:25-32` |
| [`short`](base/util.ts.md#interface-short) | function | ×35 | ×158 | An id as the views show it: its first 8 characters. | `src/base/util.ts:95-97` |
| [`RunnerEnv`](base/spawn.ts.md#interface-RunnerEnv) | type | ×28 | ×60 | The environment of the runners a caller starts (`process.env` when it gives none). | `src/base/spawn.ts:12` |
| [`factoryHome`](base/settings.ts.md#interface-factoryHome) | function | ×25 | ×31 |  | `src/base/settings.ts:232-234` |
| [`writeAtomic`](base/util.ts.md#interface-writeAtomic) | re-export | ×22 | ×27 |  | `src/base/util.ts:14` |
| [`isRecord`](base/util.ts.md#interface-isRecord) | function | ×20 | ×47 |  | `src/base/util.ts:56-58` |
| [`ifMissing`](base/util.ts.md#interface-ifMissing) | re-export | ×19 | ×41 |  | `src/base/util.ts:14` |
| [`card`](base/card.ts.md#interface-card) | function | ×17 | ×63 | The card with no undefined field, no empty list and no empty text, inside its specifications too. | `src/base/card.ts:74-79` |
| [`oneLine`](base/util.ts.md#interface-oneLine) | function | ×15 | ×29 | One line: each newline with the whitespace around it becomes one space (git output in an error). | `src/base/util.ts:77-79` |
| [`FactoryCard`](base/card.ts.md#interface-FactoryCard) | interface | ×13 | ×59 | Version 1 (contract `cards`). A renderer ignores fields it does not know. | `src/base/card.ts:32-64` |
| [`resolveSettings`](base/settings.ts.md#interface-resolveSettings) | function | ×13 | ×15 | Each key: the last layer that sets it, else the table's default. `models` and `roles` merge per name over… | `src/base/settings.ts:303-314` |
| [`nonEmpty`](base/util.ts.md#interface-nonEmpty) | function | ×12 | ×22 |  | `src/base/util.ts:151-153` |
| [`loadSettings`](base/settings.ts.md#interface-loadSettings) | function | ×11 | ×11 | `committedSettings` without its source: what every reader of a repo's settings resolves over. | `src/base/settings.ts:295-297` |
| [`recordRunFact`](base/run-facts.ts.md#interface-recordRunFact) | function | ×11 | ×14 | Appends one fact; never throws: a failed write is a tool failure of the factory and the caller goes on. | `src/base/run-facts.ts:196-202` |
| [`unlockFile`](base/lock.ts.md#interface-unlockFile) | re-export | ×11 | ×15 |  | `src/base/lock.ts:18` |
| [`withLock`](base/lock.ts.md#interface-withLock) | re-export | ×11 | ×12 |  | `src/base/lock.ts:18` |
| [`isBusy`](base/util.ts.md#interface-isBusy) | re-export | ×10 | ×11 |  | `src/base/util.ts:14` |
| [`memoryStoreRoot`](base/store.ts.md#interface-memoryStoreRoot) | function | ×10 | ×14 | Where memory-store keeps its stores: `MEMORY_STORE_ROOT`, else `~/.pi/memory_store`. | `src/base/store.ts:19-21` |
| [`outputTail`](base/util.ts.md#interface-outputTail) | function | ×10 | ×13 | The trimmed end of a command's output, `"killed"` when it printed nothing. | `src/base/util.ts:61-63` |
| [`plural`](base/util.ts.md#interface-plural) | function | ×10 | ×40 |  | `src/base/util.ts:81-83` |
| [`Exec`](base/run.ts.md#interface-Exec) | type | ×9 | ×39 |  | `src/base/run.ts:53` |
| [`loadTaskFiles`](base/config.ts.md#interface-loadTaskFiles) | function | ×9 | ×13 | `factory.yaml` and the role prompts of commit `base` in the repository of `root`. Throws on a `factory.yaml` that does… | `src/base/config.ts:196-206` |
| [`nulList`](base/git.ts.md#interface-nulList) | function | ×8 | ×13 |  | `src/base/git.ts:51-53` |
| [`primaryCheckout`](base/git.ts.md#interface-primaryCheckout) | function | ×8 | ×13 | Primary checkout of the repository `cwd` belongs to, and its git directory (where the merge lock lives). | `src/base/git.ts:66-69` |
| [`CommandResult`](base/run.ts.md#interface-CommandResult) | interface | ×7 | ×17 |  | `src/base/run.ts:37-51` |
| [`JobKind`](base/job.ts.md#interface-JobKind) | interface | ×7 | ×7 | A kind of detached job; its own module (proofs, land hooks, scouts, architect) owns its paths and its record. | `src/base/job.ts:16-31` |
| [`NO_USAGE`](base/util.ts.md#interface-NO_USAGE) | constant | ×7 | ×10 |  | `src/base/util.ts:114` |
| [`addUsage`](base/util.ts.md#interface-addUsage) | function | ×7 | ×9 | `a` plus `b`, null when both are. | `src/base/util.ts:117` |
| [`lockFile`](base/lock.ts.md#interface-lockFile) | re-export | ×7 | ×7 |  | `src/base/lock.ts:18` |
| [`mergeTrees`](base/git.ts.md#interface-mergeTrees) | function | ×7 | ×10 | `git merge-tree --write-tree` of `theirs` onto `ours` from `base`: the tree and the conflicting paths. | `src/base/git.ts:56-61` |
| [`roleTier`](base/settings.ts.md#interface-roleTier) | function | ×7 | ×7 | The tier `role` runs on. `tier`: a task's `model`, one of `roles.coder` (refused otherwise), absent its last. | `src/base/settings.ts:318-324` |
| [`runJob`](base/job.ts.md#interface-runJob) | function | ×7 | ×7 | The runner process's main: `run` writes the kind's end, then the lock is given up and the process exits. | `src/base/job.ts:90-100` |
| [`snapshotCommit`](base/git.ts.md#interface-snapshotCommit) | function | ×7 | ×7 | The working tree of `root` (`snapshotTree`) as a commit on HEAD; no branch, index or file is touched. | `src/base/git.ts:104-108` |
| [`startJob`](base/job.ts.md#interface-startJob) | function | ×7 | ×9 | Starts job `id`'s runner under its lock: `declare` runs while this process holds it, `discard` undoes it when the… | `src/base/job.ts:40-66` |
| [`RunFacts`](base/run-facts.ts.md#interface-RunFacts) | type | ×6 | ×8 |  | `src/base/run-facts.ts:61-71` |
| [`agentEngine`](base/engine.ts.md#interface-agentEngine) | function | ×6 | ×7 | The engine agents run on as threads: null unless `engine.agents` is true and the engine is reached. | `src/base/engine.ts:23-30` |
| [`dollars`](base/util.ts.md#interface-dollars) | function | ×6 | ×28 | `$2.10`; `?` for an unknown cost. | `src/base/util.ts:105-107` |
| [`lockHeld`](base/lock.ts.md#interface-lockHeld) | re-export | ×6 | ×10 |  | `src/base/lock.ts:18` |
| [`readJob`](base/job.ts.md#interface-readJob) | function | ×6 | ×8 |  | `src/base/job.ts:68-73` |
| [`taskBase`](base/git.ts.md#interface-taskBase) | function | ×6 | ×12 | The commit the task's own change sits on: its stack commit, else the merge base of HEAD and its target branch. What is… | `src/base/git.ts:155-157` |
| [`treeDiff`](base/git.ts.md#interface-treeDiff) | function | ×6 | ×6 | The tree `tree` (`snapshotTree`: untracked files included) against `base`. `LOCKFILES` go last in the patch. | `src/base/git.ts:217-229` |
| [`FactoryConfig`](base/config.ts.md#interface-FactoryConfig) | interface | ×5 | ×8 |  | `src/base/config.ts:18-49` |
| [`FactoryErrorCode`](base/util.ts.md#interface-FactoryErrorCode) | type | ×5 | ×5 |  | `src/base/util.ts:25` |
| [`TaskDiff`](base/git.ts.md#interface-TaskDiff) | interface | ×5 | ×7 |  | `src/base/git.ts:207-214` |
| [`byId`](base/util.ts.md#interface-byId) | function | ×5 | ×6 | The item whose id is `id` or starts with it; an empty id is `invalid`, none `not_found`, several `invalid`. | `src/base/util.ts:140-149` |
| [`cacheHitRate`](base/util.ts.md#interface-cacheHitRate) | function | ×5 | ×5 | Cache reads over all input tokens (input + cacheRead + cacheWrite), 0..1; null without input tokens. | `src/base/util.ts:126-130` |
| [`kiloTokens`](base/util.ts.md#interface-kiloTokens) | function | ×5 | ×11 | `115k`. | `src/base/util.ts:100-102` |
| [`ls`](base/store.ts.md#interface-ls) | function | ×5 | ×7 | The listing of `dir` (the store's root when omitted): the CLI's text, its subdirectories, its memories then documents,… | `src/base/store.ts:81-90` |
| [`onPath`](base/spawn.ts.md#interface-onPath) | function | ×5 | ×8 | `Bun.which` reads the PATH the process started with unless it is given the current one. | `src/base/spawn.ts:15-17` |
| [`piUsage`](base/util.ts.md#interface-piUsage) | function | ×5 | ×5 | Pi's `usage` of one assistant message, a field it left out counted 0; null without one. | `src/base/util.ts:133-137` |
| [`snapshotTree`](base/git.ts.md#interface-snapshotTree) | function | ×5 | ×8 | Tree id of the working tree of `root` as it is now: tracked and untracked files, ignored ones left out. Staged in a… | `src/base/git.ts:84-101` |
| [`stopProcesses`](base/spawn.ts.md#interface-stopProcesses) | function | ×5 | ×5 | Ends the runners `find` lists: SIGTERM, SIGKILL after 10 s, an error after 10 s more. Each pass signals the ones it has… | `src/base/spawn.ts:126-142` |
| [`CommandRunner`](base/run.ts.md#interface-CommandRunner) | class | ×4 | ×5 |  | `src/base/run.ts:158-188` |
| [`checkedOutBranch`](base/git.ts.md#interface-checkedOutBranch) | function | ×4 | ×4 | The short name of the branch checked out in `cwd`: a linked worktree answers its own. | `src/base/git.ts:44-49` |
| [`duration`](base/util.ts.md#interface-duration) | function | ×4 | ×23 | Milliseconds as whole minutes, rounded: `41m`, `1h06m`. | `src/base/util.ts:71-74` |
| [`isAncestor`](base/git.ts.md#interface-isAncestor) | function | ×4 | ×5 | Whether `ancestor` is an ancestor of (or is) `commit`. Throws when git fails otherwise. | `src/base/git.ts:129-133` |
| [`jsonLines`](base/util.ts.md#interface-jsonLines) | re-export | ×4 | ×5 |  | `src/base/util.ts:14` |
| [`readJsonl`](base/util.ts.md#interface-readJsonl) | function | ×4 | ×5 | `jsonLines` of the file `path`; none when it does not exist. | `src/base/util.ts:110-112` |
| [`startRunner`](base/lock.ts.md#interface-startRunner) | function | ×4 | ×4 | Starts `bun &lt;argv>` detached in `cwd` (`spawnDetached`), output appended to `log`, with `env` less the runner-only… | `src/base/lock.ts:47-61` |
| [`CardRow`](base/card.ts.md#interface-CardRow) | type | ×3 | ×12 |  | `src/base/card.ts:9` |
| [`WAVE_TIERS`](base/settings.ts.md#interface-WAVE_TIERS) | constant | ×3 | ×4 | The tiers a role and a wave's task may run on: mini serves only supervisor scouts and `tasks.start` tasks. | `src/base/settings.ts:30` |
| [`abortLeftoverRebase`](base/git.ts.md#interface-abortLeftoverRebase) | function | ×3 | ×4 | Aborts a rebase that a killed merge left behind in `root`. `exec` must be one a cancel does not stop. | `src/base/git.ts:202-205` |
| [`conflictMarkerFiles`](base/git.ts.md#interface-conflictMarkerFiles) | function | ×3 | ×3 | The files of `base..head` whose added lines hold a merge's conflict markers, sorted: `git diff --check` reports a… | `src/base/git.ts:248-259` |
| [`dropPackageSnapshots`](base/git.ts.md#interface-dropPackageSnapshots) | function | ×3 | ×3 | Deletes the package snapshots of the worktree `path` (btrfs subvolumes, `agent-subvol` when on PATH), for a caller that… | `src/base/git.ts:320-322` |
| [`facts`](base/store.ts.md#interface-facts) | function | ×3 | ×4 | The facts of the memory `path`, newest first; none when it does not exist. | `src/base/store.ts:67-75` |
| [`linkDependencies`](base/dependency-checkouts.ts.md#interface-linkDependencies) | function | ×3 | ×3 | Makes `&lt;dir>/.deps/` hold exactly a link per dependency to its shared read-only checkout of `plan` (the plan name),… | `src/base/dependency-checkouts.ts:28-37` |
| [`lockRunner`](base/lock.ts.md#interface-lockRunner) | function | ×3 | ×3 | The runner holding the lock file `path`: its pid when that process runs with `id` among its arguments, else null. | `src/base/lock.ts:30-34` |
| [`moveSession`](base/session-move.ts.md#interface-moveSession) | function | ×3 | ×3 | Points the session's folder at `slotDir`. Its file (null before its first run) is rewritten, atomically, only where it… | `src/base/session-move.ts:29-40` |
| [`recordTimeoutsIn`](base/run.ts.md#interface-recordTimeoutsIn) | function | ×3 | ×4 | Where this process records the timeouts that end a step: a task's session (its Pi), a wave's log (its runner). | `src/base/run.ts:58-60` |
| [`registeredRepos`](base/settings.ts.md#interface-registeredRepos) | function | ×3 | ×6 | The registered repositories, sorted. | `src/base/settings.ts:261-266` |
| [`requireModels`](base/models.ts.md#interface-requireModels) | function | ×3 | ×4 | Refuses (`refused`, one sentence) when the list is empty or a given model is not on it, naming it by its key (a role or… | `src/base/models.ts:51-59` |
| [`sessionFolder`](base/session-move.ts.md#interface-sessionFolder) | constant | ×3 | ×4 | The folder the session works in: its header's cwd. | `src/base/session-move.ts:14` |
| [`settingsSchema`](base/settings.ts.md#interface-settingsSchema) | function | ×3 | ×3 | The settings `scope` takes, each optional, no other key: an action's param and the check of committed settings. | `src/base/settings.ts:81-83` |
| [`stackBase`](base/git.ts.md#interface-stackBase) | function | ×3 | ×5 | The stack commit the task started on (`baseSha`): set while HEAD still descends from it and it is not on the target,… | `src/base/git.ts:141-149` |
| [`worktreePath`](base/git.ts.md#interface-worktreePath) | function | ×3 | ×3 | Where a worktree named `name` of `repo` lies when `agent-worktree` does not choose. | `src/base/git.ts:325-327` |
| [`CardFinding`](base/card.ts.md#interface-CardFinding) | type | ×2 | ×5 |  | `src/base/card.ts:10` |
| [`CardTask`](base/card.ts.md#interface-CardTask) | type | ×2 | ×3 | A wave's task; `commit` the one it landed, absent when it landed none. | `src/base/card.ts:14` |
| [`DECISION_ASK_PARAMS`](base/decision-ask.ts.md#interface-DECISION_ASK_PARAMS) | constant | ×2 | ×2 | The structured fields an ask tool's params spread beside its own `question`. | `src/base/decision-ask.ts:12-26` |
| [`FactoryErrorDetail`](base/util.ts.md#interface-FactoryErrorDetail) | type | ×2 | ×1 | `{force: true}`: a refused `tasks.remove` that `force: true` would carry out. | `src/base/util.ts:28` |
| [`GateFact`](base/run-facts.ts.md#interface-GateFact) | type | ×2 | ×9 |  | `src/base/run-facts.ts:40-47` |
| [`LOCKFILES`](base/git.ts.md#interface-LOCKFILES) | constant | ×2 | ×2 | Lockfiles: their bodies are noise in a review and go last in a patch. A change to one makes a merge run… | `src/base/git.ts:22` |
| [`LaunchFact`](base/run-facts.ts.md#interface-LaunchFact) | type | ×2 | ×4 |  | `src/base/run-facts.ts:29-36` |
| [`PromptPartInput`](base/run-facts.ts.md#interface-PromptPartInput) | type | ×2 | ×2 | A part of an agent's first context as its writer has it; the store keeps its text once by hash. | `src/base/run-facts.ts:74` |
| [`agentConfig`](base/settings.ts.md#interface-agentConfig) | function | ×2 | ×2 | The shipped `agents` with each key the machine file sets replaced; `~/` expanded in every path. | `src/base/settings.ts:145-151` |
| [`appendToolFailure`](base/run-facts.ts.md#interface-appendToolFailure) | function | ×2 | ×2 |  | `src/base/run-facts.ts:119-123` |
| [`assertCheckoutReady`](base/git.ts.md#interface-assertCheckoutReady) | function | ×2 | ×4 | Throws unless `root` is on `branch` with no merge, cherry-pick, revert or rebase in progress. | `src/base/git.ts:173-179` |
| [`connectEngine`](base/engine.ts.md#interface-connectEngine) | function | ×2 | ×2 | The engine of this process; null when it is not configured or cannot be reached. | `src/base/engine.ts:39-49` |
| [`decisionAsk`](base/decision-ask.ts.md#interface-decisionAsk) | function | ×2 | ×3 | The structured ask in `params`, or null for a free-text ask; throws naming the first broken rule. | `src/base/decision-ask.ts:32-49` |
| [`factoryExtensions`](base/settings.ts.md#interface-factoryExtensions) | function | ×2 | ×2 | Pi's `-e` sources of every factory pi in load order: the factory entry, then the configured extensions, an `npm:` one… | `src/base/settings.ts:219-221` |
| [`hookTimeoutMs`](base/config.ts.md#interface-hookTimeoutMs) | function | ×2 | ×3 | The limit of one hook run (`after_create`, `after_merge`): 10 min, `FACTORY_HOOK_TIMEOUT_MS` in tests. | `src/base/config.ts:64-66` |
| [`initDraft`](base/draft.ts.md#interface-initDraft) | function | ×2 | ×2 | `source` is the script the gates come from, empty when the template is left as it is. | `src/base/draft.ts:12-19` |
| [`jobsOf`](base/job.ts.md#interface-jobsOf) | function | ×2 | ×2 | The jobs Pi session `origin` started; a job whose record does not read is skipped. | `src/base/job.ts:76-79` |
| [`lastSlotDir`](base/session-move.ts.md#interface-lastSlotDir) | constant | ×2 | ×3 | The slot folder the session ran in last, null before its first run. | `src/base/session-move.ts:17` |
| [`rebaseInProgress`](base/git.ts.md#interface-rebaseInProgress) | function | ×2 | ×4 | The conflicting (unmerged) files of a rebase in progress in `root`, or null when no rebase is in progress. | `src/base/git.ts:182-186` |
| [`registerRepo`](base/settings.ts.md#interface-registerRepo) | function | ×2 | ×2 | Registers `repo` (a primary checkout): its registration file, empty. | `src/base/settings.ts:256-258` |
| [`releasesDir`](base/settings.ts.md#interface-releasesDir) | function | ×2 | ×15 | The factory's releases (`src/release.ts`): its link `current` names the commit every runner and Pi's plugin run. | `src/base/settings.ts:237-239` |
| [`renderDecisionAsk`](base/decision-ask.ts.md#interface-renderDecisionAsk) | function | ×2 | ×3 | The ask as plain text: question, problem, implications, then each option with the recommended and default marked. | `src/base/decision-ask.ts:52-59` |
| [`repoDirName`](base/settings.ts.md#interface-repoDirName) | function | ×2 | ×2 | Pi's directory name of a path (`/a/b` -> `--a-b--`): one sessions folder per repository, as pi-host names it. | `src/base/settings.ts:242-244` |
| [`roleModel`](base/settings.ts.md#interface-roleModel) | function | ×2 | ×3 | The model `role` runs on: the model of its `roleTier`. | `src/base/settings.ts:327-329` |
| [`runAfterCreate`](base/config.ts.md#interface-runAfterCreate) | function | ×2 | ×2 | Runs `hooks` (default: `hooks.after_create` of the worktree's `factory.yaml`) in `worktree`; throws on the first that… | `src/base/config.ts:69-77` |
| [`splitTitle`](base/util.ts.md#interface-splitTitle) | function | ×2 | ×4 | A title split at its conventional prefix; no prefix leaves `prefix` empty. | `src/base/util.ts:89-92` |
| [`taskCoderTier`](base/settings.ts.md#interface-taskCoderTier) | function | ×2 | ×2 | DECISION GATE: Coder tier of a `tasks.start` task: factory, the supervisor's tier when its role's TASK_TIERS has it,… | `src/base/settings.ts:338-343` |
| [`threadHarness`](base/settings.ts.md#interface-threadHarness) | function | ×2 | ×2 | The harness a thread of an agent on `tier` runs on: the configured one, else pi-bare. | `src/base/settings.ts:154-156` |
| [`toCents`](base/util.ts.md#interface-toCents) | function | ×2 | ×6 | A cost in dollars as whole cents, the unit of `FactoryCard.cost`; undefined while unknown. | `src/base/util.ts:66-68` |
| [`withoutPaths`](base/util.ts.md#interface-withoutPaths) | function | ×2 | ×2 | Every absolute path in free text as `&lt;path>` (one rule for the agent view and a wave's stage details). | `src/base/util.ts:156-158` |
| [`worktreeChangedPaths`](base/git.ts.md#interface-worktreeChangedPaths) | function | ×2 | ×2 | The paths that differ between `base` and the working tree of `root` (`snapshotTree`: untracked files included). | `src/base/git.ts:237-239` |
| [`worktreeChanges`](base/git.ts.md#interface-worktreeChanges) | function | ×2 | ×6 | True when tracked files in `root` differ from HEAD, staged or not; with `untracked`, also untracked files that are not… | `src/base/git.ts:192-194` |
| [`CardKind`](base/card.ts.md#interface-CardKind) | type | ×1 | ×2 | The card model: the one view model of every factory event (contract `cards`), its types and `card()`, which builds one.… | `src/base/card.ts:7` |
| [`CardSection`](base/card.ts.md#interface-CardSection) | type | ×1 | ×4 | One section of a plan's summary; `items` is never empty. | `src/base/card.ts:29` |
| [`CardSpecification`](base/card.ts.md#interface-CardSpecification) | type | ×1 | ×1 | One specification of a landed plan; `cost` in DOLLARS, unlike `FactoryCard.cost`. | `src/base/card.ts:16-27` |
| [`CardTone`](base/card.ts.md#interface-CardTone) | type | ×1 | ×5 |  | `src/base/card.ts:8` |
| [`ERROR_TAIL_CHARS`](base/util.ts.md#interface-ERROR_TAIL_CHARS) | constant | ×1 | ×1 | How much of a failed command's output an error message keeps. | `src/base/util.ts:23` |
| [`Job`](base/job.ts.md#interface-Job) | interface | ×1 | ×1 |  | `src/base/job.ts:33-37` |
| [`MergeFact`](base/run-facts.ts.md#interface-MergeFact) | type | ×1 | ×1 |  | `src/base/run-facts.ts:57` |
| [`ModelSettings`](base/settings.ts.md#interface-ModelSettings) | type | ×1 | ×1 |  | `src/base/settings.ts:73` |
| [`PlanSpecInputs`](base/run-facts.ts.md#interface-PlanSpecInputs) | type | ×1 | ×2 |  | `src/base/run-facts.ts:51-55` |
| [`ResolvedSettings`](base/settings.ts.md#interface-ResolvedSettings) | type | ×1 | ×2 |  | `src/base/settings.ts:74` |
| [`ReviewPreview`](base/config.ts.md#interface-ReviewPreview) | interface | ×1 | ×2 |  | `src/base/config.ts:51-56` |
| [`RuntimeSpan`](base/run-facts.ts.md#interface-RuntimeSpan) | type | ×1 | ×2 |  | `src/base/run-facts.ts:38` |
| [`SETTINGS`](base/settings.ts.md#interface-SETTINGS) | constant | ×1 | ×2 | Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it. | `src/base/settings.ts:40-71` |
| [`SpanKind`](base/run-facts.ts.md#interface-SpanKind) | type | ×1 | ×1 | agent: launch to exit; slot_wait: before a launch; review_wait: a round before its reviewer; answer_wait: on a… | `src/base/run-facts.ts:24` |
| [`StoreSeed`](base/store-test-kit.ts.md#interface-StoreSeed) | type | ×1 | ×1 |  | `src/base/store-test-kit.ts:10` |
| [`TASK_TIERS`](base/settings.ts.md#interface-TASK_TIERS) | constant | ×1 | ×1 | The tiers a `tasks.start` task may name, by its role. | `src/base/settings.ts:32` |
| [`TaskFiles`](base/config.ts.md#interface-TaskFiles) | interface | ×1 | ×3 |  | `src/base/config.ts:186-190` |
| [`addAllArgs`](base/git.ts.md#interface-addAllArgs) | function | ×1 | ×1 | `git add -A` arguments that leave out untracked nested repositories: one without a commit makes `add` fail, one with a… | `src/base/git.ts:75-78` |
| [`agentConfigPath`](base/settings.ts.md#interface-agentConfigPath) | function | ×1 | ×2 |  | `src/base/settings.ts:140-142` |
| [`apply`](base/store.ts.md#interface-apply) | function | ×1 | ×1 | Applies `ops` to `store`; ops that succeed stay applied when others fail. | `src/base/store.ts:33-38` |
| [`changeId`](base/git.ts.md#interface-changeId) | function | ×1 | ×1 | The patch id of `tree` against `base` (`git patch-id --stable`): the same for the same change whatever `base` is, so a… | `src/base/git.ts:265-270` |
| [`checked`](base/util.ts.md#interface-checked) | function | ×1 | ×1 | `value` when `validator` accepts it, else `invalid`: `&lt;name>: &lt;field> &lt;why>; ...`, the field a dotted JSON Pointer… | `src/base/util.ts:46-50` |
| [`coderModels`](base/settings.ts.md#interface-coderModels) | function | ×1 | ×2 | The coder models of a wave's `specs`, by task; a task's tier the coder has not is refused. | `src/base/settings.ts:333-335` |
| [`commitTitlesIfPresent`](base/git.ts.md#interface-commitTitlesIfPresent) | function | ×1 | ×1 | The short hash and subject line of each of `commits` (full hashes) still in the repository, by full hash: one git spawn. | `src/base/git.ts:306-314` |
| [`committedSettings`](base/settings.ts.md#interface-committedSettings) | function | ×1 | ×1 | The `settings` section of `factory.yaml` at the tip of `repo`'s default branch; `{}` without a default branch, the file… | `src/base/settings.ts:277-292` |
| [`create`](base/store.ts.md#interface-create) | function | ×1 | ×1 | Creates `store` when missing and declares `dirs` in it; idempotent. | `src/base/store.ts:41-43` |
| [`diffFileCounts`](base/git.ts.md#interface-diffFileCounts) | function | ×1 | ×2 | Added and removed lines per changed path of `tree` against `base`, no renames. | `src/base/git.ts:280-286` |
| [`diffFileCountsIfPresent`](base/git.ts.md#interface-diffFileCountsIfPresent) | function | ×1 | ×2 | `diffFileCounts`, or null when `base` or `tree` is no longer in the repository. | `src/base/git.ts:301-303` |
| [`fileStamp`](base/util.ts.md#interface-fileStamp) | function | ×1 | ×4 | What changes when a file is written: size and mtime; null when it is gone. | `src/base/util.ts:17-20` |
| [`handLockFile`](base/lock.ts.md#interface-handLockFile) | function | ×1 | ×1 | Passes the lock file `path` to the process `pid` (a runner this process spawned); only while this process holds it. | `src/base/lock.ts:37-40` |
| [`loadDefaults`](base/settings.ts.md#interface-loadDefaults) | function | ×1 | ×1 | The factory's default tiers and roles: every tier and role named. | `src/base/settings.ts:97-107` |
| [`loadModels`](base/models.ts.md#interface-loadModels) | function | ×1 | ×2 | A missing or empty file is `[]`. An invalid file throws an `Error` naming the file. | `src/base/models.ts:31-40` |
| [`localBranches`](base/git.ts.md#interface-localBranches) | function | ×1 | ×1 | The names of the repository's local branches. | `src/base/git.ts:35-38` |
| [`modelsCommand`](base/models.ts.md#interface-modelsCommand) | function | ×1 | ×1 | `/factory models [add &lt;id> \| remove &lt;id> \| set &lt;id> ...]`; no args lists them. Reports through `ctx.ui.notify`. | `src/base/models.ts:84-117` |
| [`parseFactoryYaml`](base/config.ts.md#interface-parseFactoryYaml) | function | ×1 | ×1 | `factory.yaml` text as `parseFactoryConfig` reads it. Throws an `Error` starting `factory.yaml:`. | `src/base/config.ts:165-173` |
| [`procAlive`](base/lock.ts.md#interface-procAlive) | function | ×1 | ×1 | Liveness from `/proc`: the pid runs and its start time is `start`, which a reused pid never repeats. | `src/base/lock.ts:25-27` |
| [`procStart`](base/lock.ts.md#interface-procStart) | re-export | ×1 | ×1 |  | `src/base/lock.ts:18` |
| [`protectedPaths`](base/config.ts.md#interface-protectedPaths) | function | ×1 | ×1 | The paths of `paths` that a protected glob matches, and every rendered map file whatever the globs. | `src/base/config.ts:176-179` |
| [`readRunFacts`](base/run-facts.ts.md#interface-readRunFacts) | function | ×1 | ×2 | The recorded facts of one wave (plus the spec inputs of the plan its `wave` fact names, and its sessions' context… | `src/base/run-facts.ts:260-269` |
| [`removePlanCheckouts`](base/dependency-checkouts.ts.md#interface-removePlanCheckouts) | function | ×1 | ×1 | Removes every shared checkout of `plan` (git worktree remove in its repository, then the folder). | `src/base/dependency-checkouts.ts:40-51` |
| [`removeUntracked`](base/git.ts.md#interface-removeUntracked) | function | ×1 | ×1 | Deletes the untracked files of `root` that are not ignored. Never `-x`: ignored files (caches, deps) stay. | `src/base/git.ts:197-199` |
| [`saveModels`](base/models.ts.md#interface-saveModels) | function | ×1 | ×1 | Checks each id (`provider/model`, else `invalid`), drops repeats (first one kept), writes atomically. | `src/base/models.ts:43-45` |
| [`stopJob`](base/job.ts.md#interface-stopJob) | function | ×1 | ×1 |  | `src/base/job.ts:81-87` |
| [`storeText`](base/run-facts.ts.md#interface-storeText) | function | ×1 | ×1 | Stores `value` once per sha256 hash and answers the hash; a failed write is logged, the hash still answered. | `src/base/run-facts.ts:152-159` |
| [`targetMoved`](base/git.ts.md#interface-targetMoved) | function | ×1 | ×3 | Whether the target branch holds commits the task branch does not build on yet. | `src/base/git.ts:160-162` |
| [`taskGit`](base/git.ts.md#interface-taskGit) | function | ×1 | ×1 | The task's git identity. Throws when `cwd` is not the root of a linked git worktree on a branch with at least one… | `src/base/git.ts:115-126` |
| [`timedOut`](base/run.ts.md#interface-timedOut) | function | ×1 | ×2 | Records that `what` ran into its limit `ms`; answers it as text for the step's error. | `src/base/run.ts:67-70` |
| [`timeoutText`](base/run.ts.md#interface-timeoutText) | function | ×1 | ×1 |  | `src/base/run.ts:62-64` |
| [`toolFailureLog`](base/run-facts.ts.md#interface-toolFailureLog) | function | ×1 | ×1 | The tool failures of the plan store `store`, or with null of the factory home. | `src/base/run-facts.ts:115-117` |
| [`writeStore`](base/store-test-kit.ts.md#interface-writeStore) | function | ×1 | ×1 |  | `src/base/store-test-kit.ts:27-39` |

**`FactoryError`** · `src/base/util.ts:31-40` · class · ×78 files · ×272 uses

```ts
export class FactoryError extends Error
```

One sentence with a code (`core.ts` names them).

**`errorText`** · `src/base/util.ts:52-54` · function · ×45 files · ×115 uses

```ts
export function errorText(error: unknown): string
```

**`runCommand`** · `src/base/run.ts:156` · constant · ×44 files · ×192 uses

```ts
export const runCommand: Exec
```

Runs one command in its own process group, nothing can cancel it. For callers that need no `CommandRunner`.

**`git`** · `src/base/git.ts:25-32` · function · ×37 files · ×166 uses

```ts
export async function git(exec: Exec, cwd: string, args: string[], env?: Record<string, string>): Promise<string>
```

Stdout of `git <args>` in `cwd`, trimmed. Throws with the end of the output when git fails.

**`short`** · `src/base/util.ts:95-97` · function · ×35 files · ×158 uses

```ts
export function short(id: string | null | undefined): string
```

An id as the views show it: its first 8 characters.

**`RunnerEnv`** · `src/base/spawn.ts:12` · type · ×28 files · ×60 uses

```ts
export type RunnerEnv
```

The environment of the runners a caller starts (`process.env` when it gives none).

**`factoryHome`** · `src/base/settings.ts:232-234` · function · ×25 files · ×31 uses

```ts
export function factoryHome(): string
```

**`writeAtomic`** · `src/base/util.ts:14` · re-export · ×22 files · ×27 uses

**`isRecord`** · `src/base/util.ts:56-58` · function · ×20 files · ×47 uses

```ts
export function isRecord(value: unknown): value is Record<string, unknown>
```

**`ifMissing`** · `src/base/util.ts:14` · re-export · ×19 files · ×41 uses

**`card`** · `src/base/card.ts:74-79` · function · ×17 files · ×63 uses

```ts
export function card(kind: CardKind, tone: CardTone, title: string, draft: Draft = {}): FactoryCard
```

The card with no undefined field, no empty list and no empty text, inside its specifications too.

**`oneLine`** · `src/base/util.ts:77-79` · function · ×15 files · ×29 uses

```ts
export function oneLine(text: string): string
```

One line: each newline with the whitespace around it becomes one space (git output in an error).

**`FactoryCard`** · `src/base/card.ts:32-64` · interface · ×13 files · ×59 uses

```ts
export interface FactoryCard
```

Version 1 (contract `cards`). A renderer ignores fields it does not know.

**`resolveSettings`** · `src/base/settings.ts:303-314` · function · ×13 files · ×15 uses

```ts
export function resolveSettings(layers: readonly StoredSettings[]): ResolvedSettings
```

Each key: the last layer that sets it, else the table's default. `models` and `roles`
merge per name over `defaults.yaml`.

**`nonEmpty`** · `src/base/util.ts:151-153` · function · ×12 files · ×22 uses

```ts
export function nonEmpty(value: unknown): string | undefined
```

**`loadSettings`** · `src/base/settings.ts:295-297` · function · ×11 files · ×11 uses

```ts
export async function loadSettings(repo: string): Promise<StoredSettings>
```

`committedSettings` without its source: what every reader of a repo's settings resolves over.

**`recordRunFact`** · `src/base/run-facts.ts:196-202` · function · ×11 files · ×14 uses

```ts
export async function recordRunFact(input: RunFactInput): Promise<void>
```

Appends one fact; never throws: a failed write is a tool failure of the factory and the caller goes on.

**`unlockFile`** · `src/base/lock.ts:18` · re-export · ×11 files · ×15 uses

**`withLock`** · `src/base/lock.ts:18` · re-export · ×11 files · ×12 uses

**`isBusy`** · `src/base/util.ts:14` · re-export · ×10 files · ×11 uses

**`memoryStoreRoot`** · `src/base/store.ts:19-21` · function · ×10 files · ×14 uses

```ts
export function memoryStoreRoot(): string
```

Where memory-store keeps its stores: `MEMORY_STORE_ROOT`, else `~/.pi/memory_store`.

**`outputTail`** · `src/base/util.ts:61-63` · function · ×10 files · ×13 uses

```ts
export function outputTail(output: string, chars: number = ERROR_TAIL_CHARS): string
```

The trimmed end of a command's output, `"killed"` when it printed nothing.

**`plural`** · `src/base/util.ts:81-83` · function · ×10 files · ×40 uses

```ts
export function plural(count: number, word: string): string
```

**`Exec`** · `src/base/run.ts:53` · type · ×9 files · ×39 uses

```ts
export type Exec
```

**`loadTaskFiles`** · `src/base/config.ts:196-206` · function · ×9 files · ×13 uses

```ts
export async function loadTaskFiles(exec: Exec, root: string, base: string): Promise<TaskFiles>
```

`factory.yaml` and the role prompts of commit `base` in the repository of `root`. Throws on a `factory.yaml` that does not parse.

**`nulList`** · `src/base/git.ts:51-53` · function · ×8 files · ×13 uses

```ts
export function nulList(text: string): string[]
```

**`primaryCheckout`** · `src/base/git.ts:66-69` · function · ×8 files · ×13 uses

```ts
export async function primaryCheckout(exec: Exec, cwd: string): Promise<{ primary: string; gitDir: string }>
```

Primary checkout of the repository `cwd` belongs to, and its git directory (where the merge lock lives).

**`CommandResult`** · `src/base/run.ts:37-51` · interface · ×7 files · ×17 uses

```ts
export interface CommandResult
```

**`JobKind`** · `src/base/job.ts:16-31` · interface · ×7 files · ×7 uses

```ts
export interface JobKind<JobRecord>
```

A kind of detached job; its own module (proofs, land hooks, scouts, architect) owns its paths and its record.

**`NO_USAGE`** · `src/base/util.ts:114` · constant · ×7 files · ×10 uses

```ts
export const NO_USAGE: Usage
```

**`addUsage`** · `src/base/util.ts:117` · function · ×7 files · ×9 uses

```ts
export function addUsage(a: Usage, b: Usage | null): Usage
```

`a` plus `b`, null when both are.

**`lockFile`** · `src/base/lock.ts:18` · re-export · ×7 files · ×7 uses

**`mergeTrees`** · `src/base/git.ts:56-61` · function · ×7 files · ×10 uses

```ts
export async function mergeTrees(exec: Exec, cwd: string, base: string, ours: string, theirs: string): Promise<{ tree: string; conflicts: string[] }>
```

`git merge-tree --write-tree` of `theirs` onto `ours` from `base`: the tree and the conflicting paths.

**`roleTier`** · `src/base/settings.ts:318-324` · function · ×7 files · ×7 uses

```ts
export function roleTier(settings: ModelSettings, role: ModelRole, tier?: Tier): Tier
```

The tier `role` runs on. `tier`: a task's `model`, one of `roles.coder` (refused otherwise), absent its last.

**`runJob`** · `src/base/job.ts:90-100` · function · ×7 files · ×7 uses

```ts
export async function runJob<R>(kind: JobKind<R>, id: string, run: () => Promise<void>): Promise<never>
```

The runner process's main: `run` writes the kind's end, then the lock is given up and the process exits.

**`snapshotCommit`** · `src/base/git.ts:104-108` · function · ×7 files · ×7 uses

```ts
export async function snapshotCommit(exec: Exec, root: string, message: string): Promise<string>
```

The working tree of `root` (`snapshotTree`) as a commit on HEAD; no branch, index or file is touched.

**`startJob`** · `src/base/job.ts:40-66` · function · ×7 files · ×9 uses

```ts
export async function startJob<R>(
  kind: JobKind<R>,
  id: string,
  launch: {
    env: RunnerEnv;
    vars?: RunnerEnv;
    cwd: string;
    args?: string[];
    /** Writes the declaration; runs while the starter holds the lock. */
    declare?: () => Promise<void>;
    /** Undoes the declaration when the runner did not start. */
    discard?: () => Promise<void>;
  },
): Promise<void>
```

Starts job `id`'s runner under its lock: `declare` runs while this process holds it, `discard` undoes it when the runner did not start.

**`RunFacts`** · `src/base/run-facts.ts:61-71` · type · ×6 files · ×8 uses

```ts
export type RunFacts
```

**`agentEngine`** · `src/base/engine.ts:23-30` · function · ×6 files · ×7 uses

```ts
export async function agentEngine(log: (line: string) => void): Promise<Engine | null>
```

The engine agents run on as threads: null unless `engine.agents` is true and the engine is reached.

**`dollars`** · `src/base/util.ts:105-107` · function · ×6 files · ×28 uses

```ts
export function dollars(cost: number | null): string
```

`$2.10`; `?` for an unknown cost.

**`lockHeld`** · `src/base/lock.ts:18` · re-export · ×6 files · ×10 uses

**`readJob`** · `src/base/job.ts:68-73` · function · ×6 files · ×8 uses

```ts
export async function readJob<R>(kind: JobKind<R>, id: string): Promise<Job<R>>
```

**`taskBase`** · `src/base/git.ts:155-157` · function · ×6 files · ×12 uses

```ts
export async function taskBase(exec: Exec, root: string, task: TaskBaseInput, head = "HEAD"): Promise<string>
```

The commit the task's own change sits on: its stack commit, else the merge base of HEAD and its target branch. What
is in it is not the task's. The diff is taken against it, and `factory.yaml` and the role prompts are read from it.

**`treeDiff`** · `src/base/git.ts:217-229` · function · ×6 files · ×6 uses

```ts
export async function treeDiff(exec: Exec, root: string, base: string, tree: string): Promise<TaskDiff>
```

The tree `tree` (`snapshotTree`: untracked files included) against `base`. `LOCKFILES` go last in the patch.

**`FactoryConfig`** · `src/base/config.ts:18-49` · interface · ×5 files · ×8 uses

```ts
export interface FactoryConfig
```

**`FactoryErrorCode`** · `src/base/util.ts:25` · type · ×5 files · ×5 uses

```ts
export type FactoryErrorCode
```

**`TaskDiff`** · `src/base/git.ts:207-214` · interface · ×5 files · ×7 uses

```ts
export interface TaskDiff
```

**`byId`** · `src/base/util.ts:140-149` · function · ×5 files · ×6 uses

```ts
export function byId<T>(items: readonly T[], idOf: (item: T) => string, id: unknown, noun: string): T
```

The item whose id is `id` or starts with it; an empty id is `invalid`, none `not_found`, several `invalid`.

**`cacheHitRate`** · `src/base/util.ts:126-130` · function · ×5 files · ×5 uses

```ts
export function cacheHitRate(usage: Usage | null): number | null
```

Cache reads over all input tokens (input + cacheRead + cacheWrite), 0..1; null without input tokens.

**`kiloTokens`** · `src/base/util.ts:100-102` · function · ×5 files · ×11 uses

```ts
export function kiloTokens(tokens: number): string
```

`115k`.

**`ls`** · `src/base/store.ts:81-90` · function · ×5 files · ×7 uses

```ts
export async function ls(store: string, dir?: string): Promise<{ text: string; dirs: string[]; facts: string[]; stores: string[] } | null>
```

The listing of `dir` (the store's root when omitted): the CLI's text, its subdirectories, its memories then
documents, the stores nested in it; null when it does not exist.

**`onPath`** · `src/base/spawn.ts:15-17` · function · ×5 files · ×8 uses

```ts
export function onPath(binary: string): string | null
```

`Bun.which` reads the PATH the process started with unless it is given the current one.

**`piUsage`** · `src/base/util.ts:133-137` · function · ×5 files · ×5 uses

```ts
export function piUsage(raw: unknown): Usage | null
```

Pi's `usage` of one assistant message, a field it left out counted 0; null without one.

**`snapshotTree`** · `src/base/git.ts:84-101` · function · ×5 files · ×8 uses

```ts
export async function snapshotTree(exec: Exec, root: string): Promise<string>
```

Tree id of the working tree of `root` as it is now: tracked and untracked files, ignored ones left out. Staged in a
scratch copy of its index: the checkout's own index stays as it is.

**`stopProcesses`** · `src/base/spawn.ts:126-142` · function · ×5 files · ×5 uses

```ts
export async function stopProcesses(find: () => Promise<number[]>, what: string): Promise<void>
```

Ends the runners `find` lists: SIGTERM, SIGKILL after 10 s, an error after 10 s more. Each pass signals the ones it
has not yet: a runner that appears meanwhile (a task's runner that ends pokes its wave) is stopped too.

**`CommandRunner`** · `src/base/run.ts:158-188` · class · ×4 files · ×5 uses

```ts
export class CommandRunner
```

**`checkedOutBranch`** · `src/base/git.ts:44-49` · function · ×4 files · ×4 uses

```ts
export async function checkedOutBranch(exec: Exec, cwd: string | undefined): Promise<string>
```

The short name of the branch checked out in `cwd`: a linked worktree answers its own.

**`duration`** · `src/base/util.ts:71-74` · function · ×4 files · ×23 uses

```ts
export function duration(ms: number): string
```

Milliseconds as whole minutes, rounded: `41m`, `1h06m`.

**`isAncestor`** · `src/base/git.ts:129-133` · function · ×4 files · ×5 uses

```ts
export async function isAncestor(exec: Exec, root: string, ancestor: string, commit: string): Promise<boolean>
```

Whether `ancestor` is an ancestor of (or is) `commit`. Throws when git fails otherwise.

**`jsonLines`** · `src/base/util.ts:14` · re-export · ×4 files · ×5 uses

**`readJsonl`** · `src/base/util.ts:110-112` · function · ×4 files · ×5 uses

```ts
export async function readJsonl<T = Record<string, unknown>>(path: string): Promise<T[]>
```

`jsonLines` of the file `path`; none when it does not exist.

**`startRunner`** · `src/base/lock.ts:47-61` · function · ×4 files · ×4 uses

```ts
export async function startRunner(runner: { lock: string; argv: string[]; env: RunnerEnv; vars?: RunnerEnv; log: string; cwd: string }): Promise<void>
```

Starts `bun <argv>` detached in `cwd` (`spawnDetached`), output appended to `log`, with `env` less the runner-only
variables plus `vars`, and hands it the lock file `lock`, which the caller holds. A runner that does not start
releases the lock and throws.

**`CardRow`** · `src/base/card.ts:9` · type · ×3 files · ×12 uses

```ts
export type CardRow
```

**`WAVE_TIERS`** · `src/base/settings.ts:30` · constant · ×3 files · ×4 uses

```ts
export const WAVE_TIERS: readonly Tier[]
```

The tiers a role and a wave's task may run on: mini serves only supervisor scouts and `tasks.start` tasks.

**`abortLeftoverRebase`** · `src/base/git.ts:202-205` · function · ×3 files · ×4 uses

```ts
export async function abortLeftoverRebase(exec: Exec, root: string): Promise<void>
```

Aborts a rebase that a killed merge left behind in `root`. `exec` must be one a cancel does not stop.

**`conflictMarkerFiles`** · `src/base/git.ts:248-259` · function · ×3 files · ×3 uses

```ts
export async function conflictMarkerFiles(exec: Exec, root: string, base: string, head: string): Promise<string[]>
```

The files of `base..head` whose added lines hold a merge's conflict markers, sorted: `git diff --check` reports a
marker line and the file at `head` opens a conflict (`<<<<<<<`). A lone `=======` (a setext heading) is no conflict.

**`dropPackageSnapshots`** · `src/base/git.ts:320-322` · function · ×3 files · ×3 uses

```ts
export async function dropPackageSnapshots(exec: Exec, path: string): Promise<void>
```

Deletes the package snapshots of the worktree `path` (btrfs subvolumes, `agent-subvol` when on PATH), for a caller
that removes the worktree next: one call each, where `git worktree remove` deletes every file of them.

**`facts`** · `src/base/store.ts:67-75` · function · ×3 files · ×4 uses

```ts
export async function facts(store: string, path: string): Promise<{ id: string; text: string }[]>
```

The facts of the memory `path`, newest first; none when it does not exist.

**`linkDependencies`** · `src/base/dependency-checkouts.ts:28-37` · function · ×3 files · ×3 uses

```ts
export async function linkDependencies(dir: string, plan: string, dependencies: readonly WaveDependency[]): Promise<void>
```

Makes `<dir>/.deps/` hold exactly a link per dependency to its shared read-only checkout of `plan` (the plan name), creating checkouts that are missing.

**`lockRunner`** · `src/base/lock.ts:30-34` · function · ×3 files · ×3 uses

```ts
export async function lockRunner(path: string, id: string): Promise<number | null>
```

The runner holding the lock file `path`: its pid when that process runs with `id` among its arguments, else null.

**`moveSession`** · `src/base/session-move.ts:29-40` · function · ×3 files · ×3 uses

```ts
export async function moveSession(session: Session, sessionFile: string | null, slotDir: string): Promise<void>
```

Points the session's folder at `slotDir`. Its file (null before its first run) is rewritten, atomically, only where it
names a slot no longer behind the folder: a header from before session folders, a resolved path in a tool's output.

**`recordTimeoutsIn`** · `src/base/run.ts:58-60` · function · ×3 files · ×4 uses

```ts
export function recordTimeoutsIn(record: (timeout: Timeout) => void): void
```

Where this process records the timeouts that end a step: a task's session (its Pi), a wave's log (its runner).

**`registeredRepos`** · `src/base/settings.ts:261-266` · function · ×3 files · ×6 uses

```ts
export async function registeredRepos(): Promise<string[]>
```

The registered repositories, sorted.

**`requireModels`** · `src/base/models.ts:51-59` · function · ×3 files · ×4 uses

```ts
export async function requireModels(models: Record<string, string | undefined>): Promise<void>
```

Refuses (`refused`, one sentence) when the list is empty or a given model is not on it, naming it by its key (a
role or a tier). A key without a model passes.

**`sessionFolder`** · `src/base/session-move.ts:14` · constant · ×3 files · ×4 uses

```ts
export const sessionFolder
```

The folder the session works in: its header's cwd.

**`settingsSchema`** · `src/base/settings.ts:81-83` · function · ×3 files · ×3 uses

```ts
export function settingsSchema(scope: Scope): Schema<StoredSettings>
```

The settings `scope` takes, each optional, no other key: an action's param and the check of committed settings.

**`stackBase`** · `src/base/git.ts:141-149` · function · ×3 files · ×5 uses

```ts
export async function stackBase(exec: Exec, root: string, task: TaskBaseInput, head = "HEAD"): Promise<string | null>
```

The stack commit the task started on (`baseSha`): set while HEAD still descends from it and it is not on the target,
i.e. it holds predecessors' changes that are not the task's. Null otherwise, also once rebased off it or pruned.

**`worktreePath`** · `src/base/git.ts:325-327` · function · ×3 files · ×3 uses

```ts
export function worktreePath(repo: string, name: string): string
```

Where a worktree named `name` of `repo` lies when `agent-worktree` does not choose.

**`CardFinding`** · `src/base/card.ts:10` · type · ×2 files · ×5 uses

```ts
export type CardFinding
```

**`CardTask`** · `src/base/card.ts:14` · type · ×2 files · ×3 uses

```ts
export type CardTask
```

A wave's task; `commit` the one it landed, absent when it landed none.

**`DECISION_ASK_PARAMS`** · `src/base/decision-ask.ts:12-26` · constant · ×2 files · ×2 uses

```ts
export const DECISION_ASK_PARAMS
```

The structured fields an ask tool's params spread beside its own `question`.

**`FactoryErrorDetail`** · `src/base/util.ts:28` · type · ×2 files · ×1 uses

```ts
export type FactoryErrorDetail
```

`{force: true}`: a refused `tasks.remove` that `force: true` would carry out.

**`GateFact`** · `src/base/run-facts.ts:40-47` · type · ×2 files · ×9 uses

```ts
export type GateFact
```

**`LOCKFILES`** · `src/base/git.ts:22` · constant · ×2 files · ×2 uses

```ts
export const LOCKFILES
```

Lockfiles: their bodies are noise in a review and go last in a patch. A change to one makes a merge run `hooks.after_merge`.

**`LaunchFact`** · `src/base/run-facts.ts:29-36` · type · ×2 files · ×4 uses

```ts
export type LaunchFact
```

**`PromptPartInput`** · `src/base/run-facts.ts:74` · type · ×2 files · ×2 uses

```ts
export type PromptPartInput
```

A part of an agent's first context as its writer has it; the store keeps its text once by hash.

**`agentConfig`** · `src/base/settings.ts:145-151` · function · ×2 files · ×2 uses

```ts
export function agentConfig(): AgentConfig
```

The shipped `agents` with each key the machine file sets replaced; `~/` expanded in every path.

**`appendToolFailure`** · `src/base/run-facts.ts:119-123` · function · ×2 files · ×2 uses

```ts
export async function appendToolFailure(store: string | null, failure: { tool: string; action: string; error: string; agent: string }, by: string): Promise<void>
```

**`assertCheckoutReady`** · `src/base/git.ts:173-179` · function · ×2 files · ×4 uses

```ts
export async function assertCheckoutReady(exec: Exec, root: string, branch: string): Promise<void>
```

Throws unless `root` is on `branch` with no merge, cherry-pick, revert or rebase in progress.

**`connectEngine`** · `src/base/engine.ts:39-49` · function · ×2 files · ×2 uses

```ts
export function connectEngine(log: (line: string) => void): Promise<Engine | null>
```

The engine of this process; null when it is not configured or cannot be reached.

**`decisionAsk`** · `src/base/decision-ask.ts:32-49` · function · ×2 files · ×3 uses

```ts
export function decisionAsk(params: AskParams): DecisionAsk | null
```

The structured ask in `params`, or null for a free-text ask; throws naming the first broken rule.

**`factoryExtensions`** · `src/base/settings.ts:219-221` · function · ×2 files · ×2 uses

```ts
export function factoryExtensions(): string[]
```

Pi's `-e` sources of every factory pi in load order: the factory entry, then the configured extensions, an `npm:` one as its installed directory.

**`hookTimeoutMs`** · `src/base/config.ts:64-66` · function · ×2 files · ×3 uses

```ts
export function hookTimeoutMs(): number
```

The limit of one hook run (`after_create`, `after_merge`): 10 min, `FACTORY_HOOK_TIMEOUT_MS` in tests.

**`initDraft`** · `src/base/draft.ts:12-19` · function · ×2 files · ×2 uses

```ts
export function initDraft(root: string): { text: string; source: string }
```

`source` is the script the gates come from, empty when the template is left as it is.

**`jobsOf`** · `src/base/job.ts:76-79` · function · ×2 files · ×2 uses

```ts
export async function jobsOf<R>(kind: JobKind<R>, origin: string): Promise<Job<R>[]>
```

The jobs Pi session `origin` started; a job whose record does not read is skipped.

**`lastSlotDir`** · `src/base/session-move.ts:17` · constant · ×2 files · ×3 uses

```ts
export const lastSlotDir
```

The slot folder the session ran in last, null before its first run.

**`rebaseInProgress`** · `src/base/git.ts:182-186` · function · ×2 files · ×4 uses

```ts
export async function rebaseInProgress(exec: Exec, root: string): Promise<string[] | null>
```

The conflicting (unmerged) files of a rebase in progress in `root`, or null when no rebase is in progress.

**`registerRepo`** · `src/base/settings.ts:256-258` · function · ×2 files · ×2 uses

```ts
export async function registerRepo(repo: string): Promise<void>
```

Registers `repo` (a primary checkout): its registration file, empty.

**`releasesDir`** · `src/base/settings.ts:237-239` · function · ×2 files · ×15 uses

```ts
export function releasesDir(): string
```

The factory's releases (`src/release.ts`): its link `current` names the commit every runner and Pi's plugin run.

**`renderDecisionAsk`** · `src/base/decision-ask.ts:52-59` · function · ×2 files · ×3 uses

```ts
export function renderDecisionAsk(ask: DecisionAsk): string
```

The ask as plain text: question, problem, implications, then each option with the recommended and default marked.

**`repoDirName`** · `src/base/settings.ts:242-244` · function · ×2 files · ×2 uses

```ts
export function repoDirName(repo: string): string
```

Pi's directory name of a path (`/a/b` -> `--a-b--`): one sessions folder per repository, as pi-host names it.

**`roleModel`** · `src/base/settings.ts:327-329` · function · ×2 files · ×3 uses

```ts
export function roleModel(settings: ModelSettings, role: ModelRole, tier?: Tier): string
```

The model `role` runs on: the model of its `roleTier`.

**`runAfterCreate`** · `src/base/config.ts:69-77` · function · ×2 files · ×2 uses

```ts
export async function runAfterCreate(exec: Exec, worktree: string, hooks?: string[][]): Promise<void>
```

Runs `hooks` (default: `hooks.after_create` of the worktree's `factory.yaml`) in `worktree`; throws on the first that fails.

**`splitTitle`** · `src/base/util.ts:89-92` · function · ×2 files · ×4 uses

```ts
export function splitTitle(title: string): { prefix: string; text: string }
```

A title split at its conventional prefix; no prefix leaves `prefix` empty.

**`taskCoderTier`** · `src/base/settings.ts:338-343` · function · ×2 files · ×2 uses

```ts
export function taskCoderTier(settings: ModelSettings, role: TaskRole, tier?: Tier): Tier
```

DECISION GATE: Coder tier of a `tasks.start` task: factory, the supervisor's tier when its role's TASK_TIERS has it, else the `coder` role's default

**`threadHarness`** · `src/base/settings.ts:154-156` · function · ×2 files · ×2 uses

```ts
export function threadHarness(tier: Tier): string
```

The harness a thread of an agent on `tier` runs on: the configured one, else pi-bare.

**`toCents`** · `src/base/util.ts:66-68` · function · ×2 files · ×6 uses

```ts
export function toCents(dollars: number | null | undefined): number | undefined
```

A cost in dollars as whole cents, the unit of `FactoryCard.cost`; undefined while unknown.

**`withoutPaths`** · `src/base/util.ts:156-158` · function · ×2 files · ×2 uses

```ts
export function withoutPaths(text: string): string
```

Every absolute path in free text as `<path>` (one rule for the agent view and a wave's stage details).

**`worktreeChangedPaths`** · `src/base/git.ts:237-239` · function · ×2 files · ×2 uses

```ts
export async function worktreeChangedPaths(exec: Exec, root: string, base: string): Promise<string[]>
```

The paths that differ between `base` and the working tree of `root` (`snapshotTree`: untracked files included).

**`worktreeChanges`** · `src/base/git.ts:192-194` · function · ×2 files · ×6 uses

```ts
export async function worktreeChanges(exec: Exec, root: string, untracked: boolean): Promise<boolean>
```

True when tracked files in `root` differ from HEAD, staged or not; with `untracked`, also untracked files that are not
ignored (explicit: porcelain follows `status.showUntrackedFiles` and `git clean` does not).

**`CardKind`** · `src/base/card.ts:7` · type · ×1 files · ×2 uses

```ts
export type CardKind
```

The card model: the one view model of every factory event (contract `cards`), its types and `card()`, which builds one.
The cards of each event and their text live in `views/cards.ts`; every area may import the model.
- `FactoryCard.cost` is in cents, every other cost in unrounded dollars. A card has no undefined field and no empty
  list: it survives a JSON round trip unchanged

**`CardSection`** · `src/base/card.ts:29` · type · ×1 files · ×4 uses

```ts
export type CardSection
```

One section of a plan's summary; `items` is never empty.

**`CardSpecification`** · `src/base/card.ts:16-27` · type · ×1 files · ×1 uses

```ts
export type CardSpecification
```

One specification of a landed plan; `cost` in DOLLARS, unlike `FactoryCard.cost`.

**`CardTone`** · `src/base/card.ts:8` · type · ×1 files · ×5 uses

```ts
export type CardTone
```

**`ERROR_TAIL_CHARS`** · `src/base/util.ts:23` · constant · ×1 files · ×1 uses

```ts
export const ERROR_TAIL_CHARS
```

How much of a failed command's output an error message keeps.

**`Job`** · `src/base/job.ts:33-37` · interface · ×1 files · ×1 uses

```ts
export interface Job<JobRecord>
```

**`MergeFact`** · `src/base/run-facts.ts:57` · type · ×1 files · ×1 uses

```ts
export type MergeFact
```

**`ModelSettings`** · `src/base/settings.ts:73` · type · ×1 files · ×1 uses

```ts
export type ModelSettings
```

**`PlanSpecInputs`** · `src/base/run-facts.ts:51-55` · type · ×1 files · ×2 uses

```ts
export type PlanSpecInputs
```

**`ResolvedSettings`** · `src/base/settings.ts:74` · type · ×1 files · ×2 uses

```ts
export type ResolvedSettings
```

**`ReviewPreview`** · `src/base/config.ts:51-56` · interface · ×1 files · ×2 uses

```ts
export interface ReviewPreview
```

**`RuntimeSpan`** · `src/base/run-facts.ts:38` · type · ×1 files · ×2 uses

```ts
export type RuntimeSpan
```

**`SETTINGS`** · `src/base/settings.ts:40-71` · constant · ×1 files · ×2 uses

```ts
export const SETTINGS: Record<string, { schema: Schema; default?: unknown; scopes: Scope[] }>
```

Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it.

**`SpanKind`** · `src/base/run-facts.ts:24` · type · ×1 files · ×1 uses

```ts
export type SpanKind
```

agent: launch to exit; slot_wait: before a launch; review_wait: a round before its reviewer; answer_wait: on a question; landing: a wave's landing, gates excluded.

**`StoreSeed`** · `src/base/store-test-kit.ts:10` · type · ×1 files · ×1 uses

```ts
export type StoreSeed
```

**`TASK_TIERS`** · `src/base/settings.ts:32` · constant · ×1 files · ×1 uses

```ts
export const TASK_TIERS: Record<TaskRole, readonly Tier[]>
```

The tiers a `tasks.start` task may name, by its role.

**`TaskFiles`** · `src/base/config.ts:186-190` · interface · ×1 files · ×3 uses

```ts
export interface TaskFiles
```

**`addAllArgs`** · `src/base/git.ts:75-78` · function · ×1 files · ×1 uses

```ts
export async function addAllArgs(exec: Exec, root: string, env?: Record<string, string>): Promise<string[]>
```

`git add -A` arguments that leave out untracked nested repositories: one without a commit makes `add` fail, one
with a commit would be staged as a gitlink. Git lists both with a trailing slash.

**`agentConfigPath`** · `src/base/settings.ts:140-142` · function · ×1 files · ×2 uses

```ts
export function agentConfigPath(): string
```

**`apply`** · `src/base/store.ts:33-38` · function · ×1 files · ×1 uses

```ts
export async function apply(store: string, ops: unknown[]): Promise<MemoryOpResult[]>
```

Applies `ops` to `store`; ops that succeed stay applied when others fail.

**`changeId`** · `src/base/git.ts:265-270` · function · ×1 files · ×1 uses

```ts
export async function changeId(exec: Exec, root: string, base: string, tree: string): Promise<string>
```

The patch id of `tree` against `base` (`git patch-id --stable`): the same for the same change whatever `base` is,
so a rebase without conflict keeps it.

**`checked`** · `src/base/util.ts:46-50` · function · ×1 files · ×1 uses

```ts
export function checked<T>(validator: Validator<T>, value: unknown, name: string): T
```

`value` when `validator` accepts it, else `invalid`: `<name>: <field> <why>; ...`, the field a dotted JSON Pointer
(`/tasks/0/key` reads `tasks.0.key`), the root `params`.

**`coderModels`** · `src/base/settings.ts:333-335` · function · ×1 files · ×2 uses

```ts
export function coderModels(settings: ModelSettings, specs: readonly { key: string; model?: Tier }[]): Record<string, string>
```

The coder models of a wave's `specs`, by task; a task's tier the coder has not is refused.

**`commitTitlesIfPresent`** · `src/base/git.ts:306-314` · function · ×1 files · ×1 uses

```ts
export async function commitTitlesIfPresent(exec: Exec, root: string, commits: readonly string[]): Promise<Map<string, { hash: string; title: string }>>
```

The short hash and subject line of each of `commits` (full hashes) still in the repository, by full hash: one git spawn.

**`committedSettings`** · `src/base/settings.ts:277-292` · function · ×1 files · ×1 uses

```ts
export async function committedSettings(repo: string): Promise<CommittedSettings>
```

The `settings` section of `factory.yaml` at the tip of `repo`'s default branch; `{}` without a default branch, the
file or the section. Throws `invalid` naming the key when the committed file is wrong.

**`create`** · `src/base/store.ts:41-43` · function · ×1 files · ×1 uses

```ts
export async function create(store: string, dirs: readonly string[]): Promise<void>
```

Creates `store` when missing and declares `dirs` in it; idempotent.

**`diffFileCounts`** · `src/base/git.ts:280-286` · function · ×1 files · ×2 uses

```ts
export async function diffFileCounts(exec: Exec, root: string, base: string, tree: string): Promise<FileCounts[]>
```

Added and removed lines per changed path of `tree` against `base`, no renames.

**`diffFileCountsIfPresent`** · `src/base/git.ts:301-303` · function · ×1 files · ×2 uses

```ts
export async function diffFileCountsIfPresent(exec: Exec, root: string, base: string, tree: string): Promise<FileCounts[] | null>
```

`diffFileCounts`, or null when `base` or `tree` is no longer in the repository.

**`fileStamp`** · `src/base/util.ts:17-20` · function · ×1 files · ×4 uses

```ts
export function fileStamp(path: string): string | null
```

What changes when a file is written: size and mtime; null when it is gone.

**`handLockFile`** · `src/base/lock.ts:37-40` · function · ×1 files · ×1 uses

```ts
export async function handLockFile(path: string, pid: number): Promise<void>
```

Passes the lock file `path` to the process `pid` (a runner this process spawned); only while this process holds it.

**`loadDefaults`** · `src/base/settings.ts:97-107` · function · ×1 files · ×1 uses

```ts
export function loadDefaults(path = DEFAULTS_PATH): ModelSettings
```

The factory's default tiers and roles: every tier and role named.

**`loadModels`** · `src/base/models.ts:31-40` · function · ×1 files · ×2 uses

```ts
export async function loadModels(): Promise<string[]>
```

A missing or empty file is `[]`. An invalid file throws an `Error` naming the file.

**`localBranches`** · `src/base/git.ts:35-38` · function · ×1 files · ×1 uses

```ts
export async function localBranches(exec: Exec, cwd: string): Promise<string[]>
```

The names of the repository's local branches.

**`modelsCommand`** · `src/base/models.ts:84-117` · function · ×1 files · ×1 uses

```ts
export async function modelsCommand(args: string, ctx: ModelsCommandContext): Promise<void>
```

`/factory models [add <id> | remove <id> | set <id> ...]`; no args lists them. Reports through `ctx.ui.notify`.

**`parseFactoryYaml`** · `src/base/config.ts:165-173` · function · ×1 files · ×1 uses

```ts
export function parseFactoryYaml(text: string): FactoryConfig
```

`factory.yaml` text as `parseFactoryConfig` reads it. Throws an `Error` starting `factory.yaml:`.

**`procAlive`** · `src/base/lock.ts:25-27` · function · ×1 files · ×1 uses

```ts
export async function procAlive(pid: number, start: string): Promise<boolean>
```

Liveness from `/proc`: the pid runs and its start time is `start`, which a reused pid never repeats.

**`procStart`** · `src/base/lock.ts:18` · re-export · ×1 files · ×1 uses

**`protectedPaths`** · `src/base/config.ts:176-179` · function · ×1 files · ×1 uses

```ts
export function protectedPaths(paths: string[], globs: string[]): string[]
```

The paths of `paths` that a protected glob matches, and every rendered map file whatever the globs.

**`readRunFacts`** · `src/base/run-facts.ts:260-269` · function · ×1 files · ×2 uses

```ts
export async function readRunFacts(scope: { wave: string } | "all"): Promise<RunFacts>
```

The recorded facts of one wave (plus the spec inputs of the plan its `wave` fact names, and its sessions' context
changes) or of every wave.
An empty store answers empty lists; a record file that exists but cannot be read throws.

**`removePlanCheckouts`** · `src/base/dependency-checkouts.ts:40-51` · function · ×1 files · ×1 uses

```ts
export async function removePlanCheckouts(plan: string): Promise<void>
```

Removes every shared checkout of `plan` (git worktree remove in its repository, then the folder).

**`removeUntracked`** · `src/base/git.ts:197-199` · function · ×1 files · ×1 uses

```ts
export async function removeUntracked(exec: Exec, root: string): Promise<void>
```

Deletes the untracked files of `root` that are not ignored. Never `-x`: ignored files (caches, deps) stay.

**`saveModels`** · `src/base/models.ts:43-45` · function · ×1 files · ×1 uses

```ts
export async function saveModels(models: string[]): Promise<void>
```

Checks each id (`provider/model`, else `invalid`), drops repeats (first one kept), writes atomically.

**`stopJob`** · `src/base/job.ts:81-87` · function · ×1 files · ×1 uses

```ts
export async function stopJob<R>(kind: JobKind<R>, id: string): Promise<void>
```

**`storeText`** · `src/base/run-facts.ts:152-159` · function · ×1 files · ×1 uses

```ts
export async function storeText(value: string): Promise<string>
```

Stores `value` once per sha256 hash and answers the hash; a failed write is logged, the hash still answered.

**`targetMoved`** · `src/base/git.ts:160-162` · function · ×1 files · ×3 uses

```ts
export async function targetMoved(exec: Exec, root: string, task: Pick<TaskGit, "mainBranch">): Promise<boolean>
```

Whether the target branch holds commits the task branch does not build on yet.

**`taskGit`** · `src/base/git.ts:115-126` · function · ×1 files · ×1 uses

```ts
export async function taskGit(exec: Exec, cwd: string, target: string): Promise<TaskGit>
```

The task's git identity. Throws when `cwd` is not the root of a linked git worktree on a branch with at least one
commit, or the branch it merges into (`target`, `settings.branch`) does not exist. A task never runs in the
repository's main checkout: that tree is the user's.

**`timedOut`** · `src/base/run.ts:67-70` · function · ×1 files · ×2 uses

```ts
export function timedOut(what: string, ms: number): string
```

Records that `what` ran into its limit `ms`; answers it as text for the step's error.

**`timeoutText`** · `src/base/run.ts:62-64` · function · ×1 files · ×1 uses

```ts
export function timeoutText({ what, ms }: Timeout): string
```

**`toolFailureLog`** · `src/base/run-facts.ts:115-117` · function · ×1 files · ×1 uses

```ts
export function toolFailureLog(store: string | null)
```

The tool failures of the plan store `store`, or with null of the factory home.

**`writeStore`** · `src/base/store-test-kit.ts:27-39` · function · ×1 files · ×1 uses

```ts
export function writeStore(root: string, store: string, data: StoreSeed): void
```
