# `src/task`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                             | Description |
| ------------------------------------------------ | --- |
| [`commit-writer.ts`](task/commit-writer.ts.md)   | Launches the committer role child that writes a conventional commit message from a diff no factory coder made. |
| [`commitmsg.ts`](task/commitmsg.ts.md)           | Pure commit-message rules: conventional title check, the format asked of a model, answer parser and git text. |
| [`core-test-kit.ts`](task/core-test-kit.ts.md)   | Shared test fixture: scratch dir, scripted fake `pi` (json and pi-slot rpc modes), real git repos and wave/plan helpers. |
| [`gates.ts`](task/gates.ts.md)                   | The one gate runner: runs gate commands in order on a tree with slot queueing, one rerun and flaky detection. |
| [`land-hook.ts`](task/land-hook.ts.md)           | Pushes landed targets and plan branches to their upstream; runs the detached `hooks.after_land` job once per landing. |
| [`launch.ts`](task/launch.ts.md)                 | Starts a task (branch, record, detached runner) and delivers messages to its session; removes tasks through git only. |
| [`map-gaps.ts`](task/map-gaps.ts.md)             | Map gaps a change leaves: headerless code files, overviews made stale and stale file notes, via repo-map at a commit. |
| [`merge.ts`](task/merge.ts.md)                   | The merge step of a task or wave: commit, bring the target in, merge gates, guarded move of the target branch. |
| [`move-target.sh`](task/move-target.sh.md)       | Shell program that moves a target branch to a task's commit under the merge lock (fast-forward or compare-and-swap). |
| [`ops.ts`](task/ops.ts.md)                       | Operations of a factory task (verbs, round end, settle, merge, resume) over OpsDeps, for Pi and thread coders. |
| [`output-limits.ts`](task/output-limits.ts.md)   | Counts a coder's output tokens per round/report span over its session entries and decides when to tell or stop it. |
| [`pipeline.ts`](task/pipeline.ts.md)             | Control flow of one task round over injected steps: gates, protected paths, tests, map gaps, then reviewing or merging. |
| [`review-browser.ts`](task/review-browser.ts.md) | The reviewer's browser on the running preview: the values a review with a ready preview gets, the one agent-browser… |
| [`reviewer.ts`](task/reviewer.ts.md)             | The reviewer child: shows the diff via read_diff, reads its verdict (Pi tool call or thread handoff) into a ReviewerRun. |
| [`runner.ts`](task/runner.ts.md)                 | Detached per-message process that runs a task's agent (Pi or t3 thread) in a pi-slot until the task rests. |
| [`session-inbox.ts`](task/session-inbox.ts.md)   | Reads of a task's Pi session file (factory entries) and its inbox of follow-up messages. |
| [`state.ts`](task/state.ts.md)                   | Pure task state: session entry shapes, the reducer that rebuilds a task Snapshot, round budget and coder feedback texts. |
| [`task-shape.ts`](task/task-shape.ts.md)         | Shape of a wave task's body (one text or change/contracts/tests): types, validator, test-file reader and markdown. |
| [`task-steps.ts`](task/task-steps.ts.md)         | Task steps that need nothing of its wave: its diff, a command to a resting task, and what removing it would drop. |
| [`task-views.ts`](task/task-views.ts.md)         | The task as clients see it (TaskView), read from its session, with timeline, scouts and per-action refusals. |
| [`tasks.ts`](task/tasks.ts.md)                   | The factory's list of tasks outside any Pi session: one JSON record per task and the task lock. |
| [`thread-task.ts`](task/thread-task.ts.md)       | A task's coder or documenter as a t3 thread (contract thread-coders): the task flow the factory Pi extension runs for a… |
| [`tool-outbox.ts`](task/tool-outbox.ts.md)       | A thread coder's tool outbox: what its tools (`pi/agent-tools.ts`, in the tool server's process) hand to the task… |
| [`worktree-sync.ts`](task/worktree-sync.ts.md)   | Brings a running coder's worktree up to a commit of its mainBranch (contract target-sync, task side). A merge, never a… |

## Imports from

- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/pi/`](pi.md)
- [`src/plan/`](plan.md)
- [`src/pool/`](pool.md)
- [`src/wave/`](wave.md)

## Imported by

- [`scripts/`](../scripts.md)
- [`src/`](../src.md)
- [`src/actions/`](actions.md)
- [`src/agents/`](agents.md)
- [`src/notify/`](notify.md)
- [`src/pi/`](pi.md)
- [`src/plan/`](plan.md)
- [`src/scenarios/`](scenarios.md)
- [`src/stats/`](stats.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)
- [`src/workspace/`](workspace.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`TaskView`](task/task-views.ts.md#interface-TaskView) | interface | ×16 | ×45 | A task as every client sees it. `running`: a live runner holds the task. | `src/task/task-views.ts:29-105` |
| [`TaskRecord`](task/tasks.ts.md#interface-TaskRecord) | interface | ×14 | ×41 |  | `src/task/tasks.ts:14-50` |
| [`RunnerEnv`](base/spawn.ts.md#interface-RunnerEnv) | re-export | ×13 | ×29 | from src/base/spawn.ts | `src/task/launch.ts:39` |
| [`tasksById`](task/tasks.ts.md#interface-tasksById) | function | ×11 | ×12 | Every task record by its id. | `src/task/tasks.ts:124-126` |
| [`isFinal`](task/state.ts.md#interface-isFinal) | constant | ×10 | ×11 |  | `src/task/state.ts:30` |
| [`listTasks`](task/tasks.ts.md#interface-listTasks) | function | ×9 | ×11 | Every task, oldest first; only those of `repo` when given. Files that are no valid task record are skipped. | `src/task/tasks.ts:113-121` |
| [`saveDeadTaskWork`](task/merge.ts.md#interface-saveDeadTaskWork) | function | ×8 | ×8 | Commits a dead task holder's work on its branch (contract task-branch) before the pool resets or removes its folder. A… | `src/task/merge.ts:202-217` |
| [`messageTask`](task/launch.ts.md#interface-messageTask) | function | ×5 | ×5 | A message for the task's coder. A live runner holds the task: one line in its inbox, which it sends to Pi as a… | `src/task/launch.ts:317-375` |
| [`readScouts`](task/task-views.ts.md#interface-readScouts) | function | ×5 | ×6 | The scouts started for `caller`, oldest first; their sessions from the caller's agent records. | `src/task/task-views.ts:254-264` |
| [`readTask`](task/tasks.ts.md#interface-readTask) | function | ×5 | ×8 | The record in `&lt;id>.json`. Throws an `Error` naming the file when `id` is no task id or the file is invalid. | `src/task/tasks.ts:100-110` |
| [`localBranchExists`](task/launch.ts.md#interface-localBranchExists) | function | ×4 | ×4 |  | `src/task/launch.ts:41-44` |
| [`messageText`](task/state.ts.md#interface-messageText) | function | ×4 | ×5 | The text parts of a message's content (a string, or parts of which only `text` ones count), joined by newlines. | `src/task/state.ts:315-319` |
| [`requireConventionalTitle`](task/commitmsg.ts.md#interface-requireConventionalTitle) | function | ×4 | ×4 | Refuses a wave or task title that is no conventional commit subject; `what` names it in the refusal. | `src/task/commitmsg.ts:34-36` |
| [`requireTarget`](task/launch.ts.md#interface-requireTarget) | function | ×4 | ×4 | Refuses a `branch` that does not exist in `repo` or holds no committed `factory.yaml`. | `src/task/launch.ts:47-52` |
| [`sessionSummary`](task/task-views.ts.md#interface-sessionSummary) | function | ×4 | ×4 | The summary of the session (none: empty), parsed again only when its file's size or mtime changed. A finished task's… | `src/task/task-views.ts:222-248` |
| [`taskMarkdown`](task/task-shape.ts.md#interface-taskMarkdown) | function | ×4 | ×6 | The task's text as markdown: what its coder, its reviewer and every view read. | `src/task/task-shape.ts:106-116` |
| [`GateStep`](task/gates.ts.md#interface-GateStep) | interface | ×3 | ×8 |  | `src/task/gates.ts:29-41` |
| [`OUTPUT_LIMIT_REASON`](task/output-limits.ts.md#interface-OUTPUT_LIMIT_REASON) | constant | ×3 | ×3 | The reason a task rests `blocked` with after its stop. | `src/task/output-limits.ts:17` |
| [`Spent`](task/state.ts.md#interface-Spent) | type | ×3 | ×4 | Wall time by key of the closed spans (ms); `since`: when the open span began. Computed while folding, never stored. A… | `src/task/state.ts:120` |
| [`TASK_SESSION_ENV`](task/session-inbox.ts.md#interface-TASK_SESSION_ENV) | constant | ×3 | ×3 | Set to `1` in the environment of the Pi a runner starts: that Pi holds a task's session (`tool.ts` reads it). | `src/task/session-inbox.ts:14` |
| [`deleteTask`](task/launch.ts.md#interface-deleteTask) | function | ×3 | ×3 | Removes the task's own branch (through git), its record, its runner log, its lock and its inbox. The session file stays. | `src/task/launch.ts:419-426` |
| [`liveRunners`](task/launch.ts.md#interface-liveRunners) | function | ×3 | ×3 | The task's live runner: the holder of its lock (`lockRunner`), named by the task's session id; as a list. | `src/task/launch.ts:383-386` |
| [`mergeTask`](task/merge.ts.md#interface-mergeTask) | function | ×3 | ×3 |  | `src/task/merge.ts:650-657` |
| [`refusal`](task/task-views.ts.md#interface-refusal) | function | ×3 | ×3 | Why the task refuses `action`, null when it takes it: the one check of each task action, which its handler throws and… | `src/task/task-views.ts:367-396` |
| [`selectionText`](task/gates.ts.md#interface-selectionText) | function | ×3 | ×3 | A selection for reading: `12/103` or `all: &lt;reason>`. | `src/task/gates.ts:68-70` |
| [`stopRunners`](task/launch.ts.md#interface-stopRunners) | function | ×3 | ×3 | Ends the task's runners (SIGTERM: the runner aborts its run and frees its pi-slot). | `src/task/launch.ts:389-391` |
| [`taskLook`](task/task-views.ts.md#interface-taskLook) | function | ×3 | ×4 | The task as clients see it, its coder's own usage (no reviews, no scouts; null: unknown, its session file missing while… | `src/task/task-views.ts:299-351` |
| [`writeTask`](task/tasks.ts.md#interface-writeTask) | function | ×3 | ×7 |  | `src/task/tasks.ts:95-97` |
| [`CONFLICT_TASKS`](task/state.ts.md#interface-CONFLICT_TASKS) | constant | ×2 | ×2 | How many conflict rounds in a row a task gets, and conflict tasks (`conflict-&lt;n>`) a wave; the next conflict blocks it. | `src/task/state.ts:369` |
| [`FailedGateRun`](task/merge.ts.md#interface-FailedGateRun) | type | ×2 | ×2 | The gate run of a failed merge gate: its `failing` step is set. | `src/task/merge.ts:144` |
| [`GateData`](task/state.ts.md#interface-GateData) | type | ×2 | ×4 | A gate step of a round (`gates`), a merge (`merge_gates`) or an `after_merge` hook, as the session stores it. | `src/task/state.ts:74` |
| [`MergeResult`](task/merge.ts.md#interface-MergeResult) | type | ×2 | ×2 | How a merge ended. `merged`: the main branch is at the task's commit (`merge.ok`). `failed`: nothing was merged, the… | `src/task/merge.ts:157-164` |
| [`MergedTask`](task/merge.ts.md#interface-MergedTask) | type | ×2 | ×2 | A task as `mergeTask` takes it, also a wave or a plan landing: its agents play no part in a merge. | `src/task/merge.ts:66` |
| [`REVIEW_BROWSER_SESSION_VALUE`](task/review-browser.ts.md#interface-REVIEW_BROWSER_SESSION_VALUE) | constant | ×2 | ×2 |  | `src/task/review-browser.ts:18` |
| [`REVIEW_DIFF_ENV`](task/reviewer.ts.md#interface-REVIEW_DIFF_ENV) | constant | ×2 | ×2 |  | `src/task/reviewer.ts:25` |
| [`REVIEW_PREVIEW_URL_VALUE`](task/review-browser.ts.md#interface-REVIEW_PREVIEW_URL_VALUE) | constant | ×2 | ×2 |  | `src/task/review-browser.ts:17` |
| [`REVIEW_SCREENSHOTS_VALUE`](task/review-browser.ts.md#interface-REVIEW_SCREENSHOTS_VALUE) | constant | ×2 | ×2 |  | `src/task/review-browser.ts:19` |
| [`ReviewerRun`](task/reviewer.ts.md#interface-ReviewerRun) | interface | ×2 | ×3 |  | `src/task/reviewer.ts:203-217` |
| [`STUB_PREFIX`](task/reviewer.ts.md#interface-STUB_PREFIX) | constant | ×2 | ×3 | How an earlier review's tool result reaches the reviewer's model (`pi/reviewer-tool.ts`). | `src/task/reviewer.ts:27` |
| [`SessionSummary`](task/task-views.ts.md#interface-SessionSummary) | interface | ×2 | ×3 | What a task's session file says (`sessionSummary`): a function of its content only. `usage` unrounded. | `src/task/task-views.ts:133-150` |
| [`StructuredBody`](task/task-shape.ts.md#interface-StructuredBody) | type | ×2 | ×2 | A task as fields, as stored: every list present. | `src/task/task-shape.ts:23-27` |
| [`TASK_BODY_PROPERTIES`](task/task-shape.ts.md#interface-TASK_BODY_PROPERTIES) | constant | ×2 | ×2 | pi-schema properties of a task's body, shared by every action and tool that writes a task. | `src/task/task-shape.ts:121-140` |
| [`TaskActionName`](task/task-views.ts.md#interface-TaskActionName) | type | ×2 | ×1 |  | `src/task/task-views.ts:115` |
| [`TaskLook`](task/task-views.ts.md#interface-TaskLook) | type | ×2 | ×9 | What `taskLook` answers. | `src/task/task-views.ts:292` |
| [`TimelineEntry`](task/task-views.ts.md#interface-TimelineEntry) | interface | ×2 | ×3 | `coder`/`user` data is `{text}`; the others carry the `factory-*` entry's data unchanged. | `src/task/task-views.ts:120-124` |
| [`approvedFrom`](task/state.ts.md#interface-approvedFrom) | function | ×2 | ×2 | `approved` is never the reviewer's own claim: it follows from the severities. Only a blocker or major finding rejects. | `src/task/state.ts:379-381` |
| [`checkTaskBody`](task/task-shape.ts.md#interface-checkTaskBody) | function | ×2 | ×2 | The body of `raw` checked and normalised; `where` starts every error (e.g. "tasks[0]"). | `src/task/task-shape.ts:77-94` |
| [`droppedWork`](task/task-steps.ts.md#interface-droppedWork) | function | ×2 | ×3 | What removing the task would drop; refused (detail `force`) without `force` when that is anything. `landed`: its… | `src/task/task-steps.ts:44-53` |
| [`failingTests`](task/gates.ts.md#interface-failingTests) | function | ×2 | ×2 | The failing test names in a run's output, at most `MAX_NAMES`, in order and without repeats. | `src/task/gates.ts:133-144` |
| [`git`](task/core-test-kit.ts.md#interface-git) | function | ×2 | ×19 |  | `src/task/core-test-kit.ts:489-491` |
| [`isResting`](task/state.ts.md#interface-isResting) | constant | ×2 | ×4 |  | `src/task/state.ts:28` |
| [`launchTask`](task/launch.ts.md#interface-launchTask) | function | ×2 | ×2 |  | `src/task/launch.ts:178-252` |
| [`moveBranch`](task/merge.ts.md#interface-moveBranch) | function | ×2 | ×2 | Moves `branch` to `commit` under the merge lock (`MOVE_TARGET_SCRIPT`); exit `TARGET_MOVED_EXIT` when the branch moved… | `src/task/merge.ts:633-648` |
| [`needsAttention`](task/task-views.ts.md#interface-needsAttention) | function | ×2 | ×2 | It rests and waits for someone: every resting state but `done`. | `src/task/task-views.ts:407-409` |
| [`passed`](task/state.ts.md#interface-passed) | function | ×2 | ×2 |  | `src/task/state.ts:374-376` |
| [`pushLanded`](task/land-hook.ts.md#interface-pushLanded) | function | ×2 | ×2 | Pushes `branch`, landed at `commit`, to its upstream; null with `push: false`. | `src/task/land-hook.ts:144-151` |
| [`rebuild`](task/state.ts.md#interface-rebuild) | function | ×2 | ×3 | The task of a session branch, or undefined when the branch holds no `factory-task` entry. Unknown `factory-*` entries… | `src/task/state.ts:299-307` |
| [`removeHome`](task/core-test-kit.ts.md#interface-removeHome) | function | ×2 | ×2 | Stops every process whose command line holds `home` (a unique temporary directory), then removes it. | `src/task/core-test-kit.ts:456-481` |
| [`runGates`](task/gates.ts.md#interface-runGates) | function | ×2 | ×2 | Runs the gates of `list` on `tree` up to the first failing one; a run with a step leaves its gate fact. | `src/task/gates.ts:201-211` |
| [`runReviewer`](task/reviewer.ts.md#interface-runReviewer) | function | ×2 | ×2 | One run of a reviewer child: the diff behind `read_diff`, the verdict read from its events. | `src/task/reviewer.ts:230-260` |
| [`scoutLastFacts`](task/task-views.ts.md#interface-scoutLastFacts) | function | ×2 | ×2 | The end of each scout that ended, by agent handle. | `src/task/task-views.ts:267-269` |
| [`sessionEntries`](task/session-inbox.ts.md#interface-sessionEntries) | function | ×2 | ×3 | The entries of the session file at `path` (none: none), only the `custom` ones of `customType` when given. A torn line… | `src/task/session-inbox.ts:21-26` |
| [`sessionTask`](task/tasks.ts.md#interface-sessionTask) | function | ×2 | ×4 | The record of the task whose Pi session is `sessionId`. | `src/task/tasks.ts:129-131` |
| [`stackCommit`](task/launch.ts.md#interface-stackCommit) | function | ×2 | ×2 | One commit on the tip of `branch` holding every reviewed change (`base` commit -> `tree`) merged in, in order, each by… | `src/task/launch.ts:122-131` |
| [`startLandHook`](task/land-hook.ts.md#interface-startLandHook) | function | ×2 | ×2 | Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`, once per landing. Nothing to run… | `src/task/land-hook.ts:114-125` |
| [`stopPiSlotHosts`](task/core-test-kit.ts.md#interface-stopPiSlotHosts) | function | ×2 | ×2 | Stops the host of every pi-slot of the test's home: a host keeps the environment of the case that started it. | `src/task/core-test-kit.ts:445-453` |
| [`tagInGroup`](task/tasks.ts.md#interface-tagInGroup) | function | ×2 | ×2 | Whether `tag` is `group` or lies under it: `a` holds `a/b`, not `ab`. | `src/task/tasks.ts:64-66` |
| [`taskLastFacts`](task/task-views.ts.md#interface-taskLastFacts) | function | ×2 | ×2 | The last fact its records hold of each run of the task, by agent handle: its coder's last state entry, its scouts' ends. | `src/task/task-views.ts:272-275` |
| [`taskTimeline`](task/task-views.ts.md#interface-taskTimeline) | function | ×2 | ×2 | The entries of the session file's complete lines from byte `since` on; `next` is the end of the last one. | `src/task/task-views.ts:441-459` |
| [`tasksIn`](task/task-views.ts.md#interface-tasksIn) | function | ×2 | ×2 | The tasks of `repo` (every repository's without), only those in the tag group `tag` when given. | `src/task/task-views.ts:462-465` |
| [`testFiles`](task/task-shape.ts.md#interface-testFiles) | function | ×2 | ×2 | The repository paths of the test files `task` names under `kinds`, each once; none for a text task or a `ui` test. | `src/task/task-shape.ts:34-39` |
| [`verdictEnding`](task/reviewer.ts.md#interface-verdictEnding) | function | ×2 | ×3 | How the reviewer finishes: on a t3 thread with its handoff, on Pi with the verdict tool. | `src/task/reviewer.ts:192-194` |
| [`BROWSER_COMMANDS`](task/review-browser.ts.md#interface-BROWSER_COMMANDS) | constant | ×1 | ×2 |  | `src/task/review-browser.ts:51` |
| [`CHECKOUT_RESET_EXIT`](task/merge.ts.md#interface-CHECKOUT_RESET_EXIT) | constant | ×1 | ×1 | Exit code of `move-target.sh` when the checkout's uncommitted changes did not apply back: it was reset, nothing moved. | `src/task/merge.ts:81` |
| [`CommitAsk`](task/ops.ts.md#interface-CommitAsk) | type | ×1 | ×1 | The commit message ask of a passed round awaiting the coder's answer: the state it passed into, the tree that passed. | `src/task/ops.ts:104` |
| [`CommitMessage`](task/commitmsg.ts.md#interface-CommitMessage) | interface | ×1 | ×1 |  | `src/task/commitmsg.ts:23-27` |
| [`ContractRef`](task/task-shape.ts.md#interface-ContractRef) | type | ×1 | ×2 | What the task builds against: a contract of the plan, or one fact of it. | `src/task/task-shape.ts:19` |
| [`ContractStamp`](task/tasks.ts.md#interface-ContractStamp) | type | ×1 | ×4 | A contract as a task saw it: the hash of the whole and of each fact (by its path in the store). | `src/task/tasks.ts:53` |
| [`DONE_REFUSAL`](task/launch.ts.md#interface-DONE_REFUSAL) | constant | ×1 | ×1 | A done task of a wave takes no message: more work for the wave is `waves.add`; a cancelled one keeps what it did. | `src/task/launch.ts:302` |
| [`GIT_ENV`](task/core-test-kit.ts.md#interface-GIT_ENV) | constant | ×1 | ×1 | The git identity and config every fixture runs git with. | `src/task/core-test-kit.ts:383-390` |
| [`LandHookEnd`](task/land-hook.ts.md#interface-LandHookEnd) | interface | ×1 | ×2 |  | `src/task/land-hook.ts:48-55` |
| [`LaunchInput`](task/launch.ts.md#interface-LaunchInput) | interface | ×1 | ×1 |  | `src/task/launch.ts:133-176` |
| [`MERGE_ATTEMPTS`](task/merge.ts.md#interface-MERGE_ATTEMPTS) | constant | ×1 | ×1 | How often a merge rebases again after the main branch moved during its merge gates. | `src/task/merge.ts:83` |
| [`MergeIntentData`](task/state.ts.md#interface-MergeIntentData) | interface | ×1 | ×3 | Written right before the step of a merge that cannot be undone, so a session that dies during it can tell on resume… | `src/task/state.ts:97-100` |
| [`OUTPUT_STOP_REFUSAL`](task/output-limits.ts.md#interface-OUTPUT_STOP_REFUSAL) | constant | ×1 | ×1 | Why a tool call after the stop is refused. | `src/task/output-limits.ts:19` |
| [`OpResult`](task/ops.ts.md#interface-OpResult) | type | ×1 | ×2 |  | `src/task/ops.ts:56` |
| [`OpsDeps`](task/ops.ts.md#interface-OpsDeps) | interface | ×1 | ×2 | The session state and the Pi capabilities the operations use. | `src/task/ops.ts:77-101` |
| [`ReviewData`](task/state.ts.md#interface-ReviewData) | interface | ×1 | ×1 |  | `src/task/state.ts:80-91` |
| [`ReviewStatus`](task/state.ts.md#interface-ReviewStatus) | type | ×1 | ×1 |  | `src/task/state.ts:33` |
| [`RunOpening`](task/ops.ts.md#interface-RunOpening) | type | ×1 | ×1 | What a run opens with: `conflict`, the feedback of a rebase that conflicts (the run opens with a `conflict` round), or… | `src/task/ops.ts:59` |
| [`STATUS_KEY`](task/ops.ts.md#interface-STATUS_KEY) | constant | ×1 | ×1 | Shows what the pipeline does: set while a round, a review or a merge runs. | `src/task/ops.ts:52` |
| [`SYNC_MESSAGE_TYPE`](task/worktree-sync.ts.md#interface-SYNC_MESSAGE_TYPE) | constant | ×1 | ×1 | Custom type of the message that tells the coder of a sync of its worktree. | `src/task/worktree-sync.ts:28` |
| [`ScoutRead`](task/task-views.ts.md#interface-ScoutRead) | type | ×1 | ×4 | A scout's view, its own usage (contract runs: null once it began running without a session file), the tokens its… | `src/task/task-views.ts:251` |
| [`SessionEntry`](task/output-limits.ts.md#interface-SessionEntry) | type | ×1 | ×1 |  | `src/task/output-limits.ts:25` |
| [`Snapshot`](task/state.ts.md#interface-Snapshot) | interface | ×1 | ×1 | What the extension knows about its task: rebuilt from the session's entries, updated with every entry it writes. | `src/task/state.ts:136-184` |
| [`SquashLanding`](task/merge.ts.md#interface-SquashLanding) | interface | ×1 | ×1 |  | `src/task/merge.ts:136-141` |
| [`StateData`](task/state.ts.md#interface-StateData) | interface | ×1 | ×1 |  | `src/task/state.ts:110-114` |
| [`TARGET_MOVED_EXIT`](task/merge.ts.md#interface-TARGET_MOVED_EXIT) | constant | ×1 | ×1 | Exit code of `move-target.sh` when the branch moved past the base of the commit it was to move to: read again and retry. | `src/task/merge.ts:79` |
| [`TASK_ENTRY`](task/core-test-kit.ts.md#interface-TASK_ENTRY) | constant | ×1 | ×2 |  | `src/task/core-test-kit.ts:605` |
| [`TASK_ID_VALUE`](task/launch.ts.md#interface-TASK_ID_VALUE) | constant | ×1 | ×1 | The thread record value naming a coder thread's task id: its tools find their task by `readTask(value)`. | `src/task/launch.ts:30` |
| [`TASK_WAVE_ENV`](task/launch.ts.md#interface-TASK_WAVE_ENV) | constant | ×1 | ×1 | The env var naming a wave task's wave to its runner, which pokes that wave when it ends with the task at rest. | `src/task/launch.ts:28` |
| [`Task`](task/state.ts.md#interface-Task) | interface | ×1 | ×1 |  | `src/task/state.ts:57-66` |
| [`TaskAgents`](task/state.ts.md#interface-TaskAgents) | interface | ×1 | ×1 | A task's launches, written once by `launchTask`: they do not change between rounds. | `src/task/state.ts:36-38` |
| [`TaskBody`](task/task-shape.ts.md#interface-TaskBody) | type | ×1 | ×2 |  | `src/task/task-shape.ts:28` |
| [`TaskWave`](task/task-views.ts.md#interface-TaskWave) | type | ×1 | ×1 | What a task's view reads of its wave, read by its caller (the wave tier's `taskWave`): null outside one, `removed` when… | `src/task/task-views.ts:130` |
| [`TestSelection`](task/gates.ts.md#interface-TestSelection) | type | ×1 | ×1 | What a step said it ran: `selected` of `total` test files, or every test for `all`, the reason. | `src/task/gates.ts:44` |
| [`TextBody`](task/task-shape.ts.md#interface-TextBody) | type | ×1 | ×1 | A task as one text: the supervisor's, the reviewer's fix, the factory's own (conflict, minors). | `src/task/task-shape.ts:21` |
| [`TimelineKind`](task/task-views.ts.md#interface-TimelineKind) | type | ×1 | ×0 |  | `src/task/task-views.ts:117` |
| [`WorktreeSync`](task/worktree-sync.ts.md#interface-WorktreeSync) | interface | ×1 | ×2 |  | `src/task/worktree-sync.ts:39-46` |
| [`appendOutbox`](task/tool-outbox.ts.md#interface-appendOutbox) | function | ×1 | ×3 |  | `src/task/tool-outbox.ts:21-24` |
| [`applyEntry`](task/state.ts.md#interface-applyEntry) | function | ×1 | ×2 |  | `src/task/state.ts:293-296` |
| [`askSupervisor`](task/ops.ts.md#interface-askSupervisor) | function | ×1 | ×1 | The coder's question to the supervisor (`factory_ask_supervisor`): the task rests in `waiting_answer` until the next… | `src/task/ops.ts:144-147` |
| [`boundarySync`](task/worktree-sync.ts.md#interface-boundarySync) | function | ×1 | ×1 | Merges the mainBranch's tip into the worktree `cwd` of a running coder's `task`; the text the coder must read of it,… | `src/task/worktree-sync.ts:74-81` |
| [`callsTool`](task/output-limits.ts.md#interface-callsTool) | function | ×1 | ×1 | Whether the entry is an assistant message calling one of `tools`. | `src/task/output-limits.ts:40-43` |
| [`caseDigits`](task/core-test-kit.ts.md#interface-caseDigits) | constant | ×1 | ×2 | `n` as the last group of an id: 12 digits. | `src/task/core-test-kit.ts:366` |
| [`caseSerial`](task/core-test-kit.ts.md#interface-caseSerial) | constant | ×1 | ×5 | The running test's serial, 1 and up; 0 outside a `caseTests` body. | `src/task/core-test-kit.ts:363` |
| [`caseTests`](task/core-test-kit.ts.md#interface-caseTests) | function | ×1 | ×2 | A `test` whose body (after `setup`, when given) runs in a scope of its own. | `src/task/core-test-kit.ts:369-380` |
| [`closeReviewBrowser`](task/review-browser.ts.md#interface-closeReviewBrowser) | function | ×1 | ×1 | Closes the browser of `session`; agent-browser exits 0 also when none runs. | `src/task/review-browser.ts:139-142` |
| [`closeSpan`](task/state.ts.md#interface-closeSpan) | function | ×1 | ×4 | Closes the open span at `at` and counts it for `key`. | `src/task/state.ts:123-125` |
| [`commitMessageFallback`](task/commitmsg.ts.md#interface-commitMessageFallback) | function | ×1 | ×2 | The message of a task whose title is used as it is: a conventional title, or the fallback of an invalid answer. | `src/task/commitmsg.ts:39-41` |
| [`conflictMessage`](task/ops.ts.md#interface-conflictMessage) | function | ×1 | ×1 | The feedback message of a `conflict` round that opens a run. | `src/task/ops.ts:117-119` |
| [`createWorktree`](task/launch.ts.md#interface-createWorktree) | function | ×1 | ×1 | The new worktree's path. A failure removes what the attempt left (a worktree on `name`, the branch `name`). | `src/task/launch.ts:86-103` |
| [`dueTelling`](task/output-limits.ts.md#interface-dueTelling) | function | ×1 | ×1 | The telling due now under the task's settings, null when none; a limit absent or 0 never fires. | `src/task/output-limits.ts:74-82` |
| [`endRound`](task/ops.ts.md#interface-endRound) | function | ×1 | ×1 | The steps of the round a coder run ended, not aborted: `stopReason` blocks it as it is (an agent error, the output… | `src/task/ops.ts:282-307` |
| [`endState`](task/ops.ts.md#interface-endState) | function | ×1 | ×1 |  | `src/task/ops.ts:127-129` |
| [`endedLandHooksOf`](task/land-hook.ts.md#interface-endedLandHooksOf) | function | ×1 | ×1 | The ended hooks `origin` declared. | `src/task/land-hook.ts:166-177` |
| [`finishMerge`](task/ops.ts.md#interface-finishMerge) | function | ×1 | ×1 | The merge of a task in `merging`, with the entries it ends in. Started without being awaited, from `agent_settled`… | `src/task/ops.ts:347-367` |
| [`followUpMessages`](task/state.ts.md#interface-followUpMessages) | function | ×1 | ×1 | The user's messages to the task of a session branch after its request, in order: the user `message` entries after the… | `src/task/state.ts:331-350` |
| [`gatesSection`](task/reviewer.ts.md#interface-gatesSection) | function | ×1 | ×2 | The prompt lines on the gates the reviewed state passed (each step's command, time and output tail, which names a test… | `src/task/reviewer.ts:287-292` |
| [`innerReruns`](task/gates.ts.md#interface-innerReruns) | function | ×1 | ×1 | What the output's last line, its trailer (`rerunsTrailer`), says the step reran: `flaky` (passed then), `failing`… | `src/task/gates.ts:110-124` |
| [`isConventionalTitle`](task/commitmsg.ts.md#interface-isConventionalTitle) | function | ×1 | ×1 |  | `src/task/commitmsg.ts:29-31` |
| [`isFactoryTurn`](task/state.ts.md#interface-isFactoryTurn) | constant | ×1 | ×1 |  | `src/task/state.ts:29` |
| [`isOutputStopped`](task/output-limits.ts.md#interface-isOutputStopped) | function | ×1 | ×3 | Whether the stop was told in the current round: the agent's tool calls are refused and its round ends blocked. | `src/task/output-limits.ts:62-64` |
| [`isTaskTag`](task/tasks.ts.md#interface-isTaskTag) | function | ×1 | ×1 |  | `src/task/tasks.ts:59-61` |
| [`landHooksDir`](task/land-hook.ts.md#interface-landHooksDir) | constant | ×1 | ×1 |  | `src/task/land-hook.ts:66` |
| [`lastFactoryState`](task/session-inbox.ts.md#interface-lastFactoryState) | function | ×1 | ×1 | The data of the last `factory-state` entry of the session file, `undefined` before the first. | `src/task/session-inbox.ts:40-42` |
| [`lastReviewerWrite`](task/reviewer.ts.md#interface-lastReviewerWrite) | function | ×1 | ×1 | When a reviewer last wrote a session file in `dir` (epoch ms), null before any. | `src/task/reviewer.ts:197-201` |
| [`lockTask`](task/tasks.ts.md#interface-lockTask) | function | ×1 | ×1 | Takes the task's lock for this process. Throws a `busy` FactoryError of one sentence while a live process holds it. | `src/task/tasks.ts:141-143` |
| [`mergeCommit`](task/merge.ts.md#interface-mergeCommit) | function | ×1 | ×1 | The commit merging `theirs` into `ours` (first parent `ours`), built without a worktree; null with the conflicting… | `src/task/merge.ts:249-254` |
| [`minorFindings`](task/state.ts.md#interface-minorFindings) | function | ×1 | ×1 |  | `src/task/state.ts:76-78` |
| [`newTaskSession`](task/ops.ts.md#interface-newTaskSession) | function | ×1 | ×1 |  | `src/task/ops.ts:112-114` |
| [`openRun`](task/ops.ts.md#interface-openRun) | function | ×1 | ×1 | The checks before a run opens on a task at rest: a rebase in progress (the coder's) is left as it is and gets a… | `src/task/ops.ts:170-190` |
| [`outputSpan`](task/output-limits.ts.md#interface-outputSpan) | function | ×1 | ×1 | The output tokens after the last entry `opensSpan` holds for, and whether a `toldType` message came after it. | `src/task/output-limits.ts:48-56` |
| [`parseVerdict`](task/reviewer.ts.md#interface-parseVerdict) | function | ×1 | ×1 | A verdict in `submit_verdict`'s parameters (a thread's handoff has the same), or a string that says what is wrong with… | `src/task/reviewer.ts:152-159` |
| [`pushPlanBranch`](task/land-hook.ts.md#interface-pushPlanBranch) | function | ×1 | ×1 | Pushes `commit` as `refs/heads/&lt;branch>` to the remote of `target`'s upstream; answers the pushed ref… | `src/task/land-hook.ts:157-163` |
| [`readDiffText`](task/reviewer.ts.md#interface-readDiffText) | function | ×1 | ×1 | `read_diff`'s text of the diff file `json` (`{paths, patch}`): all of it, or only `paths` when given. | `src/task/reviewer.ts:90-101` |
| [`readFactoryStates`](task/session-inbox.ts.md#interface-readFactoryStates) | function | ×1 | ×2 | The `factory-state` entries of the session file so far: how many, and the data of the last one. | `src/task/session-inbox.ts:29-32` |
| [`rebaseWorktree`](task/merge.ts.md#interface-rebaseWorktree) | function | ×1 | ×1 | Rebases the branch of `root` onto `mainBranch`. A conflicting rebase is aborted with `cleanup` and its conflicting… | `src/task/merge.ts:224-246` |
| [`record`](task/ops.ts.md#interface-record) | function | ×1 | ×2 | Appends an entry and keeps the snapshot in step with it. | `src/task/ops.ts:122-125` |
| [`refusesDone`](task/launch.ts.md#interface-refusesDone) | constant | ×1 | ×1 | The one rule for a message to a done task, sent by an action or typed into its session: refused in a wave, else it runs… | `src/task/launch.ts:304` |
| [`rejectingLines`](task/state.ts.md#interface-rejectingLines) | function | ×1 | ×1 | The blocker and major findings, one line each. | `src/task/state.ts:446-451` |
| [`requireRunnerStarted`](task/launch.ts.md#interface-requireRunnerStarted) | function | ×1 | ×2 | After a command that starts the task's runner: waits until the session has more than `statesBefore` `factory-state`… | `src/task/launch.ts:259-272` |
| [`rerunsTrailer`](task/gates.ts.md#interface-rerunsTrailer) | function | ×1 | ×1 | The trailer line of a step that reran `flaky` (passed then) and `reran` (failed again) itself; null when it reran… | `src/task/gates.ts:102-104` |
| [`restoreEnv`](task/core-test-kit.ts.md#interface-restoreEnv) | function | ×1 | ×1 | Sets the environment back to `saved`: a variable set since is removed. | `src/task/core-test-kit.ts:484-487` |
| [`rests`](task/task-views.ts.md#interface-rests) | function | ×1 | ×1 | No runner lives and nothing moves the task on by itself: its state is a resting one, or it is interrupted. A task… | `src/task/task-views.ts:402-404` |
| [`resumeAnswered`](task/ops.ts.md#interface-resumeAnswered) | function | ×1 | ×1 | The message that answers the open question: the coder continues the same round. Unlike `startRun` it opens no round… | `src/task/ops.ts:153-156` |
| [`resumeTask`](task/ops.ts.md#interface-resumeTask) | function | ×1 | ×1 | A task the session went down under: a merge that landed is recorded, anything else ends `blocked`/`interrupted`. A… | `src/task/ops.ts:439-452` |
| [`runReviewBrowser`](task/review-browser.ts.md#interface-runReviewBrowser) | function | ×1 | ×1 | Runs one reviewer browser call on the preview; refused before agent-browser runs when it would leave it. | `src/task/review-browser.ts:95-136` |
| [`runTaskVerb`](task/ops.ts.md#interface-runTaskVerb) | function | ×1 | ×1 | A `/factory` task verb (`args` without `/factory`): start, init, retry, cancel, reviewed. | `src/task/ops.ts:328-340` |
| [`sendCommand`](task/launch.ts.md#interface-sendCommand) | function | ×1 | ×1 | Starts `bun runner.ts` for `message` (`startRunner`), output appended to the task's log, with `env` (default… | `src/task/launch.ts:280-293` |
| [`sendToRestingTask`](task/task-steps.ts.md#interface-sendToRestingTask) | function | ×1 | ×1 | A command for a task at rest goes through a new runner; the last one must have ended first. | `src/task/task-steps.ts:30-33` |
| [`settleRun`](task/ops.ts.md#interface-settleRun) | function | ×1 | ×1 | Rests the task after its coder run ended for good: `ended` is the state the run's round steps left (undefined: none ran… | `src/task/ops.ts:314-325` |
| [`squashSubjects`](task/merge.ts.md#interface-squashSubjects) | function | ×1 | ×1 | The subjects a squash lists: `onto..head` oldest first, without merges and stack commits (a conflict task's replaced… | `src/task/merge.ts:331-334` |
| [`startRun`](task/ops.ts.md#interface-startRun) | function | ×1 | ×1 |  | `src/task/ops.ts:135-141` |
| [`summarize`](task/task-views.ts.md#interface-summarize) | function | ×1 | ×1 | The plugin's reducer (`rebuild`), and what no custom entry holds: usage, the coder's last message and the handoff of… | `src/task/task-views.ts:171-203` |
| [`syncWorktree`](task/worktree-sync.ts.md#interface-syncWorktree) | function | ×1 | ×1 | Merges `commit` into the worktree `root` of `task`; null when HEAD holds it already, conflicts with it or a git… | `src/task/worktree-sync.ts:49-68` |
| [`taskDiff`](task/task-steps.ts.md#interface-taskDiff) | function | ×1 | ×1 | `tasks.diff`: the patch of the task's branch against where it branched off its target, and its files' counts. | `src/task/task-steps.ts:14-23` |
| [`taskFiles`](task/ops.ts.md#interface-taskFiles) | function | ×1 | ×1 | The rules of the current run, read once per run from the task's base. | `src/task/ops.ts:159-163` |
| [`taskLockPath`](task/tasks.ts.md#interface-taskLockPath) | function | ×1 | ×1 |  | `src/task/tasks.ts:91-93` |
| [`taskLogPath`](task/tasks.ts.md#interface-taskLogPath) | function | ×1 | ×1 | Where the detached runner of a task writes its stdout and stderr. | `src/task/tasks.ts:87-89` |
| [`taskSpan`](task/task-views.ts.md#interface-taskSpan) | function | ×1 | ×1 | From its launch to its last state entry while it rests (done, cancelled or blocked, not interrupted), else open. | `src/task/task-views.ts:280-283` |
| [`tasksDir`](task/tasks.ts.md#interface-tasksDir) | function | ×1 | ×1 |  | `src/task/tasks.ts:78-80` |
| [`tellingDraft`](task/output-limits.ts.md#interface-tellingDraft) | function | ×1 | ×1 | The message that tells the agent, a user-role `custom_message` draft. | `src/task/output-limits.ts:85-91` |
| [`until`](task/core-test-kit.ts.md#interface-until) | function | ×1 | ×1 |  | `src/task/core-test-kit.ts:516-522` |
| [`worktreeRefusal`](task/worktree-sync.ts.md#interface-worktreeRefusal) | function | ×1 | ×1 | Why the call of `tool` writing `paths` must not run: one lies outside the worktree `cwd`; null when it may. | `src/task/worktree-sync.ts:119-124` |
| [`worktreeSection`](task/ops.ts.md#interface-worktreeSection) | function | ×1 | ×1 | The task's worktree section of the coder's context: where its work goes. | `src/task/ops.ts:107-110` |
| [`writeCommitMessage`](task/commit-writer.ts.md#interface-writeCommitMessage) | function | ×1 | ×1 | One run of the committer on `input.diff`: its message, the launch it ran with and the usage of its messages. | `src/task/commit-writer.ts:50-73` |
| [`writeFakePi`](task/core-test-kit.ts.md#interface-writeFakePi) | function | ×1 | ×1 | Writes the fake `pi` into `bin` (put it first on PATH). | `src/task/core-test-kit.ts:340-344` |

**`TaskView`** · `src/task/task-views.ts:29-105` · interface · ×16 files · ×45 uses

```ts
export interface TaskView
```

A task as every client sees it. `running`: a live runner holds the task.

**`TaskRecord`** · `src/task/tasks.ts:14-50` · interface · ×14 files · ×41 uses

```ts
export interface TaskRecord
```

**`RunnerEnv`** · `src/task/launch.ts:39` · re-export · ×13 files · ×29 uses

Defined in [`src/base/spawn.ts`](base/spawn.ts.md#interface-RunnerEnv)

**`tasksById`** · `src/task/tasks.ts:124-126` · function · ×11 files · ×12 uses

```ts
export async function tasksById(): Promise<Map<string, TaskRecord>>
```

Every task record by its id.

**`isFinal`** · `src/task/state.ts:30` · constant · ×10 files · ×11 uses

```ts
export const isFinal
```

**`listTasks`** · `src/task/tasks.ts:113-121` · function · ×9 files · ×11 uses

```ts
export async function listTasks(repo?: string): Promise<TaskRecord[]>
```

Every task, oldest first; only those of `repo` when given. Files that are no valid task record are skipped.

**`saveDeadTaskWork`** · `src/task/merge.ts:202-217` · function · ×8 files · ×8 uses

```ts
export async function saveDeadTaskWork(slot: PiSlot, deadHolder: SlotOwner): Promise<void>
```

Commits a dead task holder's work on its branch (contract task-branch) before the pool resets or removes its folder.
A missing task, session or entry, or a checkout not ready, is logged and the changes stay uncommitted.

**`messageTask`** · `src/task/launch.ts:317-375` · function · ×5 files · ×5 uses

```ts
export async function messageTask(record: TaskRecord, text: string, env?: RunnerEnv): Promise<void>
```

A message for the task's coder. A live runner holds the task: one line in its inbox, which it sends to Pi as a
follow-up. A runner that closed its run before the line came ends without sending it, so this waits until the
line is sent or the runner is gone, and then delivers it itself. With no runner (at rest, interrupted, or ended with
lines unsent): takes the task lock and starts a runner with `env` and the first unsent inbox line as its prompt, else
`text`, the lock handed to it; that runner sends the lines after it. While the task merges the runner sends nothing but
keeps Pi open for a line it holds, so a line already in the inbox is left there and the call returns. Refuses
(`refused`, one sentence) while the task merges (line not yet appended), before it has a state, or when it is final
(a line appended meanwhile is taken back), a `busy` FactoryError while another holds its lock; a line already
appended is never refused, it goes with the next runner. A done task outside a wave is not final here: it runs again.

**`readScouts`** · `src/task/task-views.ts:254-264` · function · ×5 files · ×6 uses

```ts
export async function readScouts(caller: AgentCaller): Promise<ScoutRead[]>
```

The scouts started for `caller`, oldest first; their sessions from the caller's agent records.

**`readTask`** · `src/task/tasks.ts:100-110` · function · ×5 files · ×8 uses

```ts
export async function readTask(id: string): Promise<TaskRecord>
```

The record in `<id>.json`. Throws an `Error` naming the file when `id` is no task id or the file is invalid.

**`localBranchExists`** · `src/task/launch.ts:41-44` · function · ×4 files · ×4 uses

```ts
export async function localBranchExists(repo: string, branch: string): Promise<boolean>
```

**`messageText`** · `src/task/state.ts:315-319` · function · ×4 files · ×5 uses

```ts
export function messageText(message: { content?: unknown }): string
```

The text parts of a message's content (a string, or parts of which only `text` ones count), joined by newlines.

**`requireConventionalTitle`** · `src/task/commitmsg.ts:34-36` · function · ×4 files · ×4 uses

```ts
export function requireConventionalTitle(what: string, title: string): void
```

Refuses a wave or task title that is no conventional commit subject; `what` names it in the refusal.

**`requireTarget`** · `src/task/launch.ts:47-52` · function · ×4 files · ×4 uses

```ts
export async function requireTarget(repo: string, branch: string): Promise<void>
```

Refuses a `branch` that does not exist in `repo` or holds no committed `factory.yaml`.

**`sessionSummary`** · `src/task/task-views.ts:222-248` · function · ×4 files · ×4 uses

```ts
export async function sessionSummary(session: AgentSession): Promise<SessionSummary>
```

The summary of the session (none: empty), parsed again only when its file's size or mtime changed. A finished
task's (`done`, `cancelled`) is kept on disk too: a listing does not read and parse the sessions of every task ever
run again.

**`taskMarkdown`** · `src/task/task-shape.ts:106-116` · function · ×4 files · ×6 uses

```ts
export function taskMarkdown(task: TaskBody & { files?: readonly string[] }): string
```

The task's text as markdown: what its coder, its reviewer and every view read.

**`GateStep`** · `src/task/gates.ts:29-41` · interface · ×3 files · ×8 uses

```ts
export interface GateStep
```

**`OUTPUT_LIMIT_REASON`** · `src/task/output-limits.ts:17` · constant · ×3 files · ×3 uses

```ts
export const OUTPUT_LIMIT_REASON
```

The reason a task rests `blocked` with after its stop.

**`Spent`** · `src/task/state.ts:120` · type · ×3 files · ×4 uses

```ts
export type Spent<K extends string>
```

Wall time by key of the closed spans (ms); `since`: when the open span began. Computed while folding, never stored.
A task's gate time moves from the state it ran in to `gates`.

**`TASK_SESSION_ENV`** · `src/task/session-inbox.ts:14` · constant · ×3 files · ×3 uses

```ts
export const TASK_SESSION_ENV
```

Set to `1` in the environment of the Pi a runner starts: that Pi holds a task's session (`tool.ts` reads it).

**`deleteTask`** · `src/task/launch.ts:419-426` · function · ×3 files · ×3 uses

```ts
export async function deleteTask(record: TaskRecord): Promise<void>
```

Removes the task's own branch (through git), its record,
its runner log, its lock and its inbox. The session file stays.

**`liveRunners`** · `src/task/launch.ts:383-386` · function · ×3 files · ×3 uses

```ts
export async function liveRunners(record: Pick<TaskRecord, "id" | "sessionId">): Promise<number[]>
```

The task's live runner: the holder of its lock (`lockRunner`), named by the task's session id; as a list.

**`mergeTask`** · `src/task/merge.ts:650-657` · function · ×3 files · ×3 uses

```ts
export async function mergeTask(input: MergeInput): Promise<MergeOutcome>
```

**`refusal`** · `src/task/task-views.ts:367-396` · function · ×3 files · ×3 uses

```ts
export function refusal(view: Omit<TaskView, "actions">, action: TaskActionName, wave: TaskWave): FactoryError | null
```

Why the task refuses `action`, null when it takes it: the one check of each task action, which its handler throws and
`TaskView.actions` lists. `wave`: what it reads of its wave. A task of a wave that left `building` takes no
more work but the answer to its question (invariant 2): from its review on, the gates and the reviewer have seen the
wave's branch, and a commit of the task would reach it unseen (or, once merged, be lost). A done task its wave still
counts on (neither merged, cancelled nor removed) is not removed: removed, it would count as cancelled and strand the
tasks waiting for it; `waves.remove` removes it with its wave (`wave` null).

**`selectionText`** · `src/task/gates.ts:68-70` · function · ×3 files · ×3 uses

```ts
export function selectionText(selection: TestSelection): string
```

A selection for reading: `12/103` or `all: <reason>`.

**`stopRunners`** · `src/task/launch.ts:389-391` · function · ×3 files · ×3 uses

```ts
export function stopRunners(record: Pick<TaskRecord, "id" | "sessionId">): Promise<void>
```

Ends the task's runners (SIGTERM: the runner aborts its run and frees its pi-slot).

**`taskLook`** · `src/task/task-views.ts:299-351` · function · ×3 files · ×4 uses

```ts
export async function taskLook(record: TaskRecord, wave: TaskWave): Promise<TaskLook>
```

The task as clients see it, its coder's own usage (no reviews, no scouts; null: unknown, its session file missing
while no runner starts it), its wall time by state and its scouts.
`wave`: what it reads of its wave (`TaskWave`).

**`writeTask`** · `src/task/tasks.ts:95-97` · function · ×3 files · ×7 uses

```ts
export async function writeTask(record: TaskRecord): Promise<void>
```

**`CONFLICT_TASKS`** · `src/task/state.ts:369` · constant · ×2 files · ×2 uses

```ts
export const CONFLICT_TASKS
```

How many conflict rounds in a row a task gets, and conflict tasks (`conflict-<n>`) a wave; the next conflict blocks it.

**`FailedGateRun`** · `src/task/merge.ts:144` · type · ×2 files · ×2 uses

```ts
export type FailedGateRun
```

The gate run of a failed merge gate: its `failing` step is set.

**`GateData`** · `src/task/state.ts:74` · type · ×2 files · ×4 uses

```ts
export type GateData
```

A gate step of a round (`gates`), a merge (`merge_gates`) or an `after_merge` hook, as the session stores it.

**`MergeResult`** · `src/task/merge.ts:157-164` · type · ×2 files · ×2 uses

```ts
export type MergeResult
```

How a merge ended. `merged`: the main branch is at the task's commit (`merge.ok`). `failed`: nothing was merged, the
`factory-merge` data says why. `conflict`: bringing the main branch in (`integrateTarget`) conflicted on `files` and was aborted.
`gate_failed`: a merge gate failed on the rebased branch. `stale_notes`: files of the rebased change whose note is
stale (`staleNotes`), never for an `asIs` branch. `dirty`: an `asIs` worktree held more than HEAD's
tree before its merge, or its tracked files differ from HEAD after its merge gates, which then passed on a tree the
target would not get. Nothing was merged after any of these. A `failed` move that collided with the target checkout's
uncommitted changes names their files (`checkoutCollides`); that checkout is as it was. One whose target moved on each
attempt is marked `movedEveryAttempt`. `conflict_markers`: the
change's added lines hold a merge's conflict markers in `files`.

**`MergedTask`** · `src/task/merge.ts:66` · type · ×2 files · ×2 uses

```ts
export type MergedTask
```

A task as `mergeTask` takes it, also a wave or a plan landing: its agents play no part in a merge.

**`REVIEW_BROWSER_SESSION_VALUE`** · `src/task/review-browser.ts:18` · constant · ×2 files · ×2 uses

```ts
export const REVIEW_BROWSER_SESSION_VALUE
```

**`REVIEW_DIFF_ENV`** · `src/task/reviewer.ts:25` · constant · ×2 files · ×2 uses

```ts
export const REVIEW_DIFF_ENV
```

**`REVIEW_PREVIEW_URL_VALUE`** · `src/task/review-browser.ts:17` · constant · ×2 files · ×2 uses

```ts
export const REVIEW_PREVIEW_URL_VALUE
```

**`REVIEW_SCREENSHOTS_VALUE`** · `src/task/review-browser.ts:19` · constant · ×2 files · ×2 uses

```ts
export const REVIEW_SCREENSHOTS_VALUE
```

**`ReviewerRun`** · `src/task/reviewer.ts:203-217` · interface · ×2 files · ×3 uses

```ts
export interface ReviewerRun
```

**`STUB_PREFIX`** · `src/task/reviewer.ts:27` · constant · ×2 files · ×3 uses

```ts
export const STUB_PREFIX
```

How an earlier review's tool result reaches the reviewer's model (`pi/reviewer-tool.ts`).

**`SessionSummary`** · `src/task/task-views.ts:133-150` · interface · ×2 files · ×3 uses

```ts
export interface SessionSummary
```

What a task's session file says (`sessionSummary`): a function of its content only. `usage` unrounded.

**`StructuredBody`** · `src/task/task-shape.ts:23-27` · type · ×2 files · ×2 uses

```ts
export type StructuredBody
```

A task as fields, as stored: every list present.

**`TASK_BODY_PROPERTIES`** · `src/task/task-shape.ts:121-140` · constant · ×2 files · ×2 uses

```ts
export const TASK_BODY_PROPERTIES
```

pi-schema properties of a task's body, shared by every action and tool that writes a task.

**`TaskActionName`** · `src/task/task-views.ts:115` · type · ×2 files · ×1 uses

```ts
export type TaskActionName
```

**`TaskLook`** · `src/task/task-views.ts:292` · type · ×2 files · ×9 uses

```ts
export type TaskLook
```

What `taskLook` answers.

**`TimelineEntry`** · `src/task/task-views.ts:120-124` · interface · ×2 files · ×3 uses

```ts
export interface TimelineEntry
```

`coder`/`user` data is `{text}`; the others carry the `factory-*` entry's data unchanged.

**`approvedFrom`** · `src/task/state.ts:379-381` · function · ×2 files · ×2 uses

```ts
export function approvedFrom(status: ReviewStatus, findings: Finding[]): boolean
```

`approved` is never the reviewer's own claim: it follows from the severities. Only a blocker or major finding rejects.

**`checkTaskBody`** · `src/task/task-shape.ts:77-94` · function · ×2 files · ×2 uses

```ts
export function checkTaskBody(raw: Record<string, unknown>, where: string): TaskBody
```

The body of `raw` checked and normalised; `where` starts every error (e.g. "tasks[0]").

**`droppedWork`** · `src/task/task-steps.ts:44-53` · function · ×2 files · ×3 uses

```ts
export async function droppedWork(record: TaskRecord, force: boolean, landed = false): Promise<string | null>
```

What removing the task would drop; refused (detail `force`) without `force` when that is anything. `landed`: its
commits are merged whatever its branch holds (a done task of a merged wave: squashed or rebased, they are copies there).

**`failingTests`** · `src/task/gates.ts:133-144` · function · ×2 files · ×2 uses

```ts
export function failingTests(output: string): string[]
```

The failing test names in a run's output, at most `MAX_NAMES`, in order and without repeats.

**`git`** · `src/task/core-test-kit.ts:489-491` · function · ×2 files · ×19 uses

```ts
export function git(cwd: string, ...args: string[]): string
```

**`isResting`** · `src/task/state.ts:28` · constant · ×2 files · ×4 uses

```ts
export const isResting
```

**`launchTask`** · `src/task/launch.ts:178-252` · function · ×2 files · ×2 uses

```ts
export async function launchTask(input: LaunchInput): Promise<TaskRecord>
```

**`moveBranch`** · `src/task/merge.ts:633-648` · function · ×2 files · ×2 uses

```ts
export async function moveBranch(move: BranchMove): Promise<CommandResult>
```

Moves `branch` to `commit` under the merge lock (`MOVE_TARGET_SCRIPT`); exit `TARGET_MOVED_EXIT` when the branch
moved meanwhile, `CHECKOUT_RESET_EXIT` when its checkout's uncommitted changes conflict with it, nothing moved. Each
try takes the lock or gives up at once. The update is not killed by a cancel: a fast-forward cut in half leaves the
branch's checkout partly updated. The wait between tries is, and a lock that stays taken ends in a timeout.

**`needsAttention`** · `src/task/task-views.ts:407-409` · function · ×2 files · ×2 uses

```ts
export function needsAttention(view: TaskView): boolean
```

It rests and waits for someone: every resting state but `done`.

**`passed`** · `src/task/state.ts:374-376` · function · ×2 files · ×2 uses

```ts
export function passed(result: CommandResult): boolean
```

**`pushLanded`** · `src/task/land-hook.ts:144-151` · function · ×2 files · ×2 uses

```ts
export async function pushLanded(repo: string, branch: string, commit: string, config: FactoryConfig): Promise<PushOutcome | null>
```

Pushes `branch`, landed at `commit`, to its upstream; null with `push: false`.

**`rebuild`** · `src/task/state.ts:299-307` · function · ×2 files · ×3 uses

```ts
export function rebuild(entries: Iterable<{ type?: unknown }>): Snapshot | undefined
```

The task of a session branch, or undefined when the branch holds no `factory-task` entry. Unknown `factory-*` entries are skipped.

**`removeHome`** · `src/task/core-test-kit.ts:456-481` · function · ×2 files · ×2 uses

```ts
export function removeHome(home: string): void
```

Stops every process whose command line holds `home` (a unique temporary directory), then removes it.

**`runGates`** · `src/task/gates.ts:201-211` · function · ×2 files · ×2 uses

```ts
export async function runGates(list: readonly string[][], tree: GateTree): Promise<GateRun>
```

Runs the gates of `list` on `tree` up to the first failing one; a run with a step leaves its gate fact.

**`runReviewer`** · `src/task/reviewer.ts:230-260` · function · ×2 files · ×2 uses

```ts
export async function runReviewer(input: ReviewerLaunch): Promise<ReviewerRun>
```

One run of a reviewer child: the diff behind `read_diff`, the verdict read from its events.

**`scoutLastFacts`** · `src/task/task-views.ts:267-269` · function · ×2 files · ×2 uses

```ts
export function scoutLastFacts(scouts: readonly ScoutRead[]): [string, string][]
```

The end of each scout that ended, by agent handle.

**`sessionEntries`** · `src/task/session-inbox.ts:21-26` · function · ×2 files · ×3 uses

```ts
export async function sessionEntries(path: string | null, customType?: string): Promise<Record<string, unknown>[]>
```

The entries of the session file at `path` (none: none), only the `custom` ones of `customType` when given. A torn line
is skipped. With `customType` a line is parsed only if it holds the type's name: most of a session is tool output, and
every state read would parse all of it.

**`sessionTask`** · `src/task/tasks.ts:129-131` · function · ×2 files · ×4 uses

```ts
export async function sessionTask(sessionId: string): Promise<TaskRecord | undefined>
```

The record of the task whose Pi session is `sessionId`.

**`stackCommit`** · `src/task/launch.ts:122-131` · function · ×2 files · ×2 uses

```ts
export async function stackCommit(exec: Exec, repo: string, branch: string, changes: readonly { base: string; tree: string }[]): Promise<string | null>
```

One commit on the tip of `branch` holding every reviewed change (`base` commit -> `tree`) merged in, in order, each
by a three-way merge from its `base`; null at the first conflict. Touches no worktree and no ref.

**`startLandHook`** · `src/task/land-hook.ts:114-125` · function · ×2 files · ×2 uses

```ts
export async function startLandHook(hook: LandHook, env: RunnerEnv): Promise<void>
```

Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`, once per landing. Nothing to
run or tell (no commands, no refused push): no start.

**`stopPiSlotHosts`** · `src/task/core-test-kit.ts:445-453` · function · ×2 files · ×2 uses

```ts
export async function stopPiSlotHosts(): Promise<void>
```

Stops the host of every pi-slot of the test's home: a host keeps the environment of the case that started it.

**`tagInGroup`** · `src/task/tasks.ts:64-66` · function · ×2 files · ×2 uses

```ts
export function tagInGroup(tag: string, group: string): boolean
```

Whether `tag` is `group` or lies under it: `a` holds `a/b`, not `ab`.

**`taskLastFacts`** · `src/task/task-views.ts:272-275` · function · ×2 files · ×2 uses

```ts
export function taskLastFacts({ view, scouts }: TaskLook): Map<string, string>
```

The last fact its records hold of each run of the task, by agent handle: its coder's last state entry, its scouts' ends.

**`taskTimeline`** · `src/task/task-views.ts:441-459` · function · ×2 files · ×2 uses

```ts
export async function taskTimeline(record: TaskRecord, since: number): Promise<{ entries: TimelineEntry[]; next: number }>
```

The entries of the session file's complete lines from byte `since` on; `next` is the end of the last one.

**`tasksIn`** · `src/task/task-views.ts:462-465` · function · ×2 files · ×2 uses

```ts
export async function tasksIn(repo: string | undefined, tag: string | undefined): Promise<TaskRecord[]>
```

The tasks of `repo` (every repository's without), only those in the tag group `tag` when given.

**`testFiles`** · `src/task/task-shape.ts:34-39` · function · ×2 files · ×2 uses

```ts
export function testFiles(task: TaskBody, kinds: readonly TestKind[] = FILE_TEST_KINDS): string[]
```

The repository paths of the test files `task` names under `kinds`, each once; none for a text task or a `ui` test.

**`verdictEnding`** · `src/task/reviewer.ts:192-194` · function · ×2 files · ×3 uses

```ts
export function verdictEnding(isThread: boolean): string
```

How the reviewer finishes: on a t3 thread with its handoff, on Pi with the verdict tool.

**`BROWSER_COMMANDS`** · `src/task/review-browser.ts:51` · constant · ×1 files · ×2 uses

```ts
export const BROWSER_COMMANDS
```

**`CHECKOUT_RESET_EXIT`** · `src/task/merge.ts:81` · constant · ×1 files · ×1 uses

```ts
export const CHECKOUT_RESET_EXIT
```

Exit code of `move-target.sh` when the checkout's uncommitted changes did not apply back: it was reset, nothing moved.

**`CommitAsk`** · `src/task/ops.ts:104` · type · ×1 files · ×1 uses

```ts
export type CommitAsk
```

The commit message ask of a passed round awaiting the coder's answer: the state it passed into, the tree that passed.

**`CommitMessage`** · `src/task/commitmsg.ts:23-27` · interface · ×1 files · ×1 uses

```ts
export interface CommitMessage
```

**`ContractRef`** · `src/task/task-shape.ts:19` · type · ×1 files · ×2 uses

```ts
export type ContractRef
```

What the task builds against: a contract of the plan, or one fact of it.

**`ContractStamp`** · `src/task/tasks.ts:53` · type · ×1 files · ×4 uses

```ts
export type ContractStamp
```

A contract as a task saw it: the hash of the whole and of each fact (by its path in the store).

**`DONE_REFUSAL`** · `src/task/launch.ts:302` · constant · ×1 files · ×1 uses

```ts
export const DONE_REFUSAL
```

A done task of a wave takes no message: more work for the wave is `waves.add`; a cancelled one keeps what it did.

**`GIT_ENV`** · `src/task/core-test-kit.ts:383-390` · constant · ×1 files · ×1 uses

```ts
export const GIT_ENV
```

The git identity and config every fixture runs git with.

**`LandHookEnd`** · `src/task/land-hook.ts:48-55` · interface · ×1 files · ×2 uses

```ts
export interface LandHookEnd extends LandHook
```

**`LaunchInput`** · `src/task/launch.ts:133-176` · interface · ×1 files · ×1 uses

```ts
export interface LaunchInput
```

**`MERGE_ATTEMPTS`** · `src/task/merge.ts:83` · constant · ×1 files · ×1 uses

```ts
export const MERGE_ATTEMPTS
```

How often a merge rebases again after the main branch moved during its merge gates.

**`MergeIntentData`** · `src/task/state.ts:97-100` · interface · ×1 files · ×3 uses

```ts
export interface MergeIntentData
```

Written right before the step of a merge that cannot be undone, so a session that dies during it can tell on resume
whether the merge landed: `commit` is the commit the main branch moves to, `before` where it was.

**`OUTPUT_STOP_REFUSAL`** · `src/task/output-limits.ts:19` · constant · ×1 files · ×1 uses

```ts
export const OUTPUT_STOP_REFUSAL
```

Why a tool call after the stop is refused.

**`OpResult`** · `src/task/ops.ts:56` · type · ×1 files · ×2 uses

```ts
export type OpResult
```

**`OpsDeps`** · `src/task/ops.ts:77-101` · interface · ×1 files · ×2 uses

```ts
export interface OpsDeps
```

The session state and the Pi capabilities the operations use.

**`ReviewData`** · `src/task/state.ts:80-91` · interface · ×1 files · ×1 uses

```ts
export interface ReviewData
```

**`ReviewStatus`** · `src/task/state.ts:33` · type · ×1 files · ×1 uses

```ts
export type ReviewStatus
```

**`RunOpening`** · `src/task/ops.ts:59` · type · ×1 files · ×1 uses

```ts
export type RunOpening
```

What a run opens with: `conflict`, the feedback of a rebase that conflicts (the run opens with a `conflict` round), or `failed`, why none opens.

**`STATUS_KEY`** · `src/task/ops.ts:52` · constant · ×1 files · ×1 uses

```ts
export const STATUS_KEY
```

Shows what the pipeline does: set while a round, a review or a merge runs.

**`SYNC_MESSAGE_TYPE`** · `src/task/worktree-sync.ts:28` · constant · ×1 files · ×1 uses

```ts
export const SYNC_MESSAGE_TYPE
```

Custom type of the message that tells the coder of a sync of its worktree.

**`ScoutRead`** · `src/task/task-views.ts:251` · type · ×1 files · ×4 uses

```ts
export type ScoutRead
```

A scout's view, its own usage (contract runs: null once it began running without a session file), the tokens its session holds now and its first turn's usage.

**`SessionEntry`** · `src/task/output-limits.ts:25` · type · ×1 files · ×1 uses

```ts
export type SessionEntry
```

**`Snapshot`** · `src/task/state.ts:136-184` · interface · ×1 files · ×1 uses

```ts
export interface Snapshot
```

What the extension knows about its task: rebuilt from the session's entries, updated with every entry it writes.

**`SquashLanding`** · `src/task/merge.ts:136-141` · interface · ×1 files · ×1 uses

```ts
export interface SquashLanding
```

**`StateData`** · `src/task/state.ts:110-114` · interface · ×1 files · ×1 uses

```ts
export interface StateData
```

**`TARGET_MOVED_EXIT`** · `src/task/merge.ts:79` · constant · ×1 files · ×1 uses

```ts
export const TARGET_MOVED_EXIT
```

Exit code of `move-target.sh` when the branch moved past the base of the commit it was to move to: read again and retry.

**`TASK_ENTRY`** · `src/task/core-test-kit.ts:605` · constant · ×1 files · ×2 uses

```ts
export const TASK_ENTRY
```

**`TASK_ID_VALUE`** · `src/task/launch.ts:30` · constant · ×1 files · ×1 uses

```ts
export const TASK_ID_VALUE
```

The thread record value naming a coder thread's task id: its tools find their task by `readTask(value)`.

**`TASK_WAVE_ENV`** · `src/task/launch.ts:28` · constant · ×1 files · ×1 uses

```ts
export const TASK_WAVE_ENV
```

The env var naming a wave task's wave to its runner, which pokes that wave when it ends with the task at rest.

**`Task`** · `src/task/state.ts:57-66` · interface · ×1 files · ×1 uses

```ts
export interface Task extends StartPayload
```

**`TaskAgents`** · `src/task/state.ts:36-38` · interface · ×1 files · ×1 uses

```ts
export interface TaskAgents
```

A task's launches, written once by `launchTask`: they do not change between rounds.

**`TaskBody`** · `src/task/task-shape.ts:28` · type · ×1 files · ×2 uses

```ts
export type TaskBody
```

**`TaskWave`** · `src/task/task-views.ts:130` · type · ×1 files · ×1 uses

```ts
export type TaskWave
```

What a task's view reads of its wave, read by its caller (the wave tier's `taskWave`): null outside one, `removed`
when its wave is gone. `isFinal`: the stage is one the wave rests in for good.

**`TestSelection`** · `src/task/gates.ts:44` · type · ×1 files · ×1 uses

```ts
export type TestSelection
```

What a step said it ran: `selected` of `total` test files, or every test for `all`, the reason.

**`TextBody`** · `src/task/task-shape.ts:21` · type · ×1 files · ×1 uses

```ts
export type TextBody
```

A task as one text: the supervisor's, the reviewer's fix, the factory's own (conflict, minors).

**`TimelineKind`** · `src/task/task-views.ts:117` · type · ×1 files · ×0 uses

```ts
export type TimelineKind
```

**`WorktreeSync`** · `src/task/worktree-sync.ts:39-46` · interface · ×1 files · ×2 uses

```ts
export interface WorktreeSync
```

**`appendOutbox`** · `src/task/tool-outbox.ts:21-24` · function · ×1 files · ×3 uses

```ts
export async function appendOutbox(session: AgentSession, line: OutboxLine): Promise<void>
```

**`applyEntry`** · `src/task/state.ts:293-296` · function · ×1 files · ×2 uses

```ts
export function applyEntry<K extends EntryType>(snapshot: Snapshot | undefined, customType: K, data: EntryData[K], at = new Date().toISOString()): Snapshot | undefined
```

**`askSupervisor`** · `src/task/ops.ts:144-147` · function · ×1 files · ×1 uses

```ts
export function askSupervisor(deps: OpsDeps, current: Snapshot, text: string, ask?: DecisionAsk): void
```

The coder's question to the supervisor (`factory_ask_supervisor`): the task rests in `waiting_answer` until the next message.

**`boundarySync`** · `src/task/worktree-sync.ts:74-81` · function · ×1 files · ×1 uses

```ts
export async function boundarySync(exec: Exec, cwd: string, task: Pick<Task, "branch" | "mainBranch">, record: Pick<TaskRecord, "wave" | "repo" | "origin"> | undefined, facts: SyncFacts): Promise<string | null>
```

Merges the mainBranch's tip into the worktree `cwd` of a running coder's `task`; the text the coder must read of it,
null when none. A failure is logged and leaves the coder's turn as it is.

**`callsTool`** · `src/task/output-limits.ts:40-43` · function · ×1 files · ×1 uses

```ts
export function callsTool(entry: SessionEntry, tools: readonly string[]): boolean
```

Whether the entry is an assistant message calling one of `tools`.

**`caseDigits`** · `src/task/core-test-kit.ts:366` · constant · ×1 files · ×2 uses

```ts
export const caseDigits
```

`n` as the last group of an id: 12 digits.

**`caseSerial`** · `src/task/core-test-kit.ts:363` · constant · ×1 files · ×5 uses

```ts
export const caseSerial
```

The running test's serial, 1 and up; 0 outside a `caseTests` body.

**`caseTests`** · `src/task/core-test-kit.ts:369-380` · function · ×1 files · ×2 uses

```ts
export function caseTests(setup?: () => void | Promise<void>): (name: string, body: () => unknown, timeoutMs?: number) => void
```

A `test` whose body (after `setup`, when given) runs in a scope of its own.

**`closeReviewBrowser`** · `src/task/review-browser.ts:139-142` · function · ×1 files · ×1 uses

```ts
export async function closeReviewBrowser(exec: Exec, session: string): Promise<void>
```

Closes the browser of `session`; agent-browser exits 0 also when none runs.

**`closeSpan`** · `src/task/state.ts:123-125` · function · ×1 files · ×4 uses

```ts
export function closeSpan<K extends string>(spent: Spent<K>, key: K, at: string): Spent<K>
```

Closes the open span at `at` and counts it for `key`.

**`commitMessageFallback`** · `src/task/commitmsg.ts:39-41` · function · ×1 files · ×2 uses

```ts
export function commitMessageFallback(taskTitle: string): CommitMessage
```

The message of a task whose title is used as it is: a conventional title, or the fallback of an invalid answer.

**`conflictMessage`** · `src/task/ops.ts:117-119` · function · ×1 files · ×1 uses

```ts
export function conflictMessage(round: number, content: string): CoderMessage
```

The feedback message of a `conflict` round that opens a run.

**`createWorktree`** · `src/task/launch.ts:86-103` · function · ×1 files · ×1 uses

```ts
export async function createWorktree(exec: Exec, repo: string, name: string, base: string): Promise<string>
```

The new worktree's path. A failure removes what the attempt left (a worktree on `name`, the branch `name`).

**`dueTelling`** · `src/task/output-limits.ts:74-82` · function · ×1 files · ×1 uses

```ts
export function dueTelling(entries: readonly SessionEntry[], settings: Settings): OutputTelling | null
```

The telling due now under the task's settings, null when none; a limit absent or 0 never fires.

**`endRound`** · `src/task/ops.ts:282-307` · function · ×1 files · ×1 uses

```ts
export async function endRound(deps: OpsDeps, current: Snapshot, run: { stopReason: string | null; answer: string }, asked: CommitAsk | undefined): Promise<{ result: RoundResult; commitAsk?: CommitAsk }>
```

The steps of the round a coder run ended, not aborted: `stopReason` blocks it as it is (an agent error, the output
limit); else the answer `answer` (the run's last text) to the open commit message ask `asked`, unless the coder
changed files with it, else the round's pipeline. Answers its entries and, for a passed round, its commit message ask.

**`endState`** · `src/task/ops.ts:127-129` · function · ×1 files · ×1 uses

```ts
export function endState(deps: OpsDeps, current: Snapshot, state: State, reason: string): void
```

**`endedLandHooksOf`** · `src/task/land-hook.ts:166-177` · function · ×1 files · ×1 uses

```ts
export async function endedLandHooksOf(origin: string): Promise<LandHookEnd[]>
```

The ended hooks `origin` declared.

**`finishMerge`** · `src/task/ops.ts:347-367` · function · ×1 files · ×1 uses

```ts
export async function finishMerge(deps: OpsDeps, current: Snapshot): Promise<void>
```

The merge of a task in `merging`, with the entries it ends in. Started without being awaited, from `agent_settled`
after a passed `auto` round and from `applyReviewed`. A rebase that conflicts, or a merge gate that fails on the
rebased branch, sends its feedback, which starts the coder's round unless the run's rounds are used up.

**`followUpMessages`** · `src/task/state.ts:331-350` · function · ×1 files · ×1 uses

```ts
export function followUpMessages(entries: Iterable<{ type: string }>): string[]
```

The user's messages to the task of a session branch after its request, in order: the user `message` entries after
the `factory-task` entry but the first (the request `/factory start` sends), `/factory` commands and the prompts of
`/factory retry`. Feedback is a `custom_message` entry and never one of them.

**`gatesSection`** · `src/task/reviewer.ts:287-292` · function · ×1 files · ×2 uses

```ts
export function gatesSection(gates: GateData[]): string[]
```

The prompt lines on the gates the reviewed state passed (each step's command, time and output tail, which names a
test step's files): the reviewer reads them instead of running them again.

**`innerReruns`** · `src/task/gates.ts:110-124` · function · ×1 files · ×1 uses

```ts
export function innerReruns(output: string): { flaky: string[]; failing: string[]; reran: boolean }
```

What the output's last line, its trailer (`rerunsTrailer`), says the step reran: `flaky` (passed then), `failing`
(failed again), `reran` whether it reran anything.

**`isConventionalTitle`** · `src/task/commitmsg.ts:29-31` · function · ×1 files · ×1 uses

```ts
export function isConventionalTitle(title: string): boolean
```

**`isFactoryTurn`** · `src/task/state.ts:29` · constant · ×1 files · ×1 uses

```ts
export const isFactoryTurn
```

**`isOutputStopped`** · `src/task/output-limits.ts:62-64` · function · ×1 files · ×3 uses

```ts
export function isOutputStopped(entries: Iterable<SessionEntry>): boolean
```

Whether the stop was told in the current round: the agent's tool calls are refused and its round ends blocked.

**`isTaskTag`** · `src/task/tasks.ts:59-61` · function · ×1 files · ×1 uses

```ts
export function isTaskTag(tag: string): boolean
```

**`landHooksDir`** · `src/task/land-hook.ts:66` · constant · ×1 files · ×1 uses

```ts
export const landHooksDir
```

**`lastFactoryState`** · `src/task/session-inbox.ts:40-42` · function · ×1 files · ×1 uses

```ts
export async function lastFactoryState(sessionDir: string, sessionId: string): Promise<StateData | undefined>
```

The data of the last `factory-state` entry of the session file, `undefined` before the first.

**`lastReviewerWrite`** · `src/task/reviewer.ts:197-201` · function · ×1 files · ×1 uses

```ts
export async function lastReviewerWrite(dir: string): Promise<number | null>
```

When a reviewer last wrote a session file in `dir` (epoch ms), null before any.

**`lockTask`** · `src/task/tasks.ts:141-143` · function · ×1 files · ×1 uses

```ts
export async function lockTask(id: string): Promise<void>
```

Takes the task's lock for this process. Throws a `busy` FactoryError of one sentence while a live process holds it.

**`mergeCommit`** · `src/task/merge.ts:249-254` · function · ×1 files · ×1 uses

```ts
export async function mergeCommit(exec: Exec, cwd: string, ours: string, theirs: string, message: string): Promise<{ commit: string | null; conflicts: string[] }>
```

The commit merging `theirs` into `ours` (first parent `ours`), built without a worktree; null with the conflicting paths.

**`minorFindings`** · `src/task/state.ts:76-78` · function · ×1 files · ×1 uses

```ts
export function minorFindings(round: number, findings: readonly Finding[]): MinorFinding[]
```

**`newTaskSession`** · `src/task/ops.ts:112-114` · function · ×1 files · ×1 uses

```ts
export function newTaskSession(): TaskSession
```

**`openRun`** · `src/task/ops.ts:170-190` · function · ×1 files · ×1 uses

```ts
export async function openRun(deps: OpsDeps, current: Snapshot): Promise<RunOpening>
```

The checks before a run opens on a task at rest: a rebase in progress (the coder's) is left as it is and gets a
`conflict` round, else the worktree is committed and rebased onto the target branch, a conflicting rebase aborted
into a `conflict` round, any other failure of it returned as `failed`.

**`outputSpan`** · `src/task/output-limits.ts:48-56` · function · ×1 files · ×1 uses

```ts
export function outputSpan(entries: Iterable<SessionEntry>, opensSpan: (entry: SessionEntry) => boolean, toldType: string): OutputSpan
```

The output tokens after the last entry `opensSpan` holds for, and whether a `toldType` message came after it.

**`parseVerdict`** · `src/task/reviewer.ts:152-159` · function · ×1 files · ×1 uses

```ts
export function parseVerdict(value: unknown): Verdict | string
```

A verdict in `submit_verdict`'s parameters (a thread's handoff has the same), or a string that says what is wrong with it.

**`pushPlanBranch`** · `src/task/land-hook.ts:157-163` · function · ×1 files · ×1 uses

```ts
export async function pushPlanBranch(repo: string, branch: string, target: string, commit: string, config: FactoryConfig): Promise<string>
```

Pushes `commit` as `refs/heads/<branch>` to the remote of `target`'s upstream; answers the pushed ref
(`<remote>/<branch> at <commit>`) or why it was not pushed.

**`readDiffText`** · `src/task/reviewer.ts:90-101` · function · ×1 files · ×1 uses

```ts
export function readDiffText(json: string, paths?: readonly string[]): string
```

`read_diff`'s text of the diff file `json` (`{paths, patch}`): all of it, or only `paths` when given.

**`readFactoryStates`** · `src/task/session-inbox.ts:29-32` · function · ×1 files · ×2 uses

```ts
export async function readFactoryStates(sessionDir: string, sessionId: string): Promise<{ count: number; last: StateData | undefined }>
```

The `factory-state` entries of the session file so far: how many, and the data of the last one.

**`rebaseWorktree`** · `src/task/merge.ts:224-246` · function · ×1 files · ×1 uses

```ts
export async function rebaseWorktree(exec: Exec, cleanup: Exec, root: string, mainBranch: string, stack: string | null = null): Promise<string[] | null>
```

Rebases the branch of `root` onto `mainBranch`. A conflicting rebase is aborted with `cleanup` and its conflicting
files returned, else null. Any other failure throws. `--autostash` carries what is not committed (protected paths)
over the rebase; when it does not apply back, the branch is reset to its commit before with them restored, and throws.

**`record`** · `src/task/ops.ts:122-125` · function · ×1 files · ×2 uses

```ts
export function record<K extends EntryType>(deps: OpsDeps, customType: K, data: EntryData[K]): void
```

Appends an entry and keeps the snapshot in step with it.

**`refusesDone`** · `src/task/launch.ts:304` · constant · ×1 files · ×1 uses

```ts
export const refusesDone
```

The one rule for a message to a done task, sent by an action or typed into its session: refused in a wave, else it runs again.

**`rejectingLines`** · `src/task/state.ts:446-451` · function · ×1 files · ×1 uses

```ts
export function rejectingLines(findings: readonly Finding[]): string
```

The blocker and major findings, one line each.

**`requireRunnerStarted`** · `src/task/launch.ts:259-272` · function · ×1 files · ×2 uses

```ts
export async function requireRunnerStarted(record: TaskRecord, statesBefore: number, signal?: AbortSignal): Promise<void>
```

After a command that starts the task's runner: waits until the session has more than `statesBefore` `factory-state`
entries (the runner runs) or the runner ended without one (`failed`, naming the last line of its log). A runner still
alive after `RUNNER_START_WAIT_MS` or waiting for a pi-slot counts as started; `signal` ends the wait.

**`rerunsTrailer`** · `src/task/gates.ts:102-104` · function · ×1 files · ×1 uses

```ts
export function rerunsTrailer(flaky: readonly string[], reran: readonly string[]): string | null
```

The trailer line of a step that reran `flaky` (passed then) and `reran` (failed again) itself; null when it reran nothing.

**`restoreEnv`** · `src/task/core-test-kit.ts:484-487` · function · ×1 files · ×1 uses

```ts
export function restoreEnv(saved: NodeJS.ProcessEnv): void
```

Sets the environment back to `saved`: a variable set since is removed.

**`rests`** · `src/task/task-views.ts:402-404` · function · ×1 files · ×1 uses

```ts
export function rests(view: TaskView): boolean
```

No runner lives and nothing moves the task on by itself: its state is a resting one, or it is interrupted. A task
waiting for the factory (`isFactoryTurn`: its wave's reviewer) does not rest.

**`resumeAnswered`** · `src/task/ops.ts:153-156` · function · ×1 files · ×1 uses

```ts
export function resumeAnswered(deps: OpsDeps, current: Snapshot): void
```

The message that answers the open question: the coder continues the same round. Unlike `startRun` it opens no round
(the run's budget stays spent) and `openRun` does not come first, so the worktree is neither squashed nor rebased.

**`resumeTask`** · `src/task/ops.ts:439-452` · function · ×1 files · ×1 uses

```ts
export async function resumeTask(deps: OpsDeps, current: Snapshot): Promise<void>
```

A task the session went down under: a merge that landed is recorded, anything else ends `blocked`/`interrupted`. A
rebase a dead merge leaves in progress is aborted.

**`runReviewBrowser`** · `src/task/review-browser.ts:95-136` · function · ×1 files · ×1 uses

```ts
export async function runReviewBrowser(call: BrowserCall, value: ReviewValue, exec: Exec, cwd: string): Promise<{ text: string; isError: boolean }>
```

Runs one reviewer browser call on the preview; refused before agent-browser runs when it would leave it.

**`runTaskVerb`** · `src/task/ops.ts:328-340` · function · ×1 files · ×1 uses

```ts
export async function runTaskVerb(deps: OpsDeps, args: string): Promise<OpResult>
```

A `/factory` task verb (`args` without `/factory`): start, init, retry, cancel, reviewed.

**`sendCommand`** · `src/task/launch.ts:280-293` · function · ×1 files · ×1 uses

```ts
export async function sendCommand(record: TaskRecord, message: string, env: RunnerEnv = process.env): Promise<void>
```

Starts `bun runner.ts` for `message` (`startRunner`), output appended to the task's log, with `env` (default
`process.env`) plus the lock path, the task's wave (`TASK_WAVE_ENV`, which the runner pokes when it ends with the
task at rest). The caller holds the task lock
(`lockTask`): it passes to the runner, which removes it when it exits.

**`sendToRestingTask`** · `src/task/task-steps.ts:30-33` · function · ×1 files · ×1 uses

```ts
export async function sendToRestingTask(record: TaskRecord, message: string, env: RunnerEnv | undefined): Promise<void>
```

A command for a task at rest goes through a new runner; the last one must have ended first.

**`settleRun`** · `src/task/ops.ts:314-325` · function · ×1 files · ×1 uses

```ts
export function settleRun(deps: OpsDeps, current: Snapshot, ended: State | undefined, aborted: boolean): boolean
```

Rests the task after its coder run ended for good: `ended` is the state the run's round steps left (undefined: none
ran or a later entry moved it), `aborted` whether the run was aborted. True when the round passed and its merge is
due: the caller starts `finishMerge`.

**`squashSubjects`** · `src/task/merge.ts:331-334` · function · ×1 files · ×1 uses

```ts
export async function squashSubjects(exec: Exec, root: string, onto: string, head: string): Promise<string[]>
```

The subjects a squash lists: `onto..head` oldest first, without merges and stack commits (a conflict task's replaced head sits on one).

**`startRun`** · `src/task/ops.ts:135-141` · function · ×1 files · ×1 uses

```ts
export function startRun(deps: OpsDeps, current: Snapshot, trigger: Trigger, { conflict }: RunOpening): void
```

**`summarize`** · `src/task/task-views.ts:171-203` · function · ×1 files · ×1 uses

```ts
export function summarize(entries: Record<string, unknown>[]): SessionSummary
```

The plugin's reducer (`rebuild`), and what no custom entry holds: usage, the coder's last message and the handoff of
its report, the last message holding a `Handoff` label (neither counts its answer to the commit message ask).

**`syncWorktree`** · `src/task/worktree-sync.ts:49-68` · function · ×1 files · ×1 uses

```ts
export async function syncWorktree(exec: Exec, root: string, task: Pick<Task, "branch" | "mainBranch">, commit: string): Promise<WorktreeSync | null>
```

Merges `commit` into the worktree `root` of `task`; null when HEAD holds it already, conflicts with it or a git operation is in progress.

**`taskDiff`** · `src/task/task-steps.ts:14-23` · function · ×1 files · ×1 uses

```ts
export async function taskDiff(record: TaskRecord): Promise<{ diff: string; files: Awaited<ReturnType<typeof diffFileCounts>> }>
```

`tasks.diff`: the patch of the task's branch against where it branched off its target, and its files' counts.

**`taskFiles`** · `src/task/ops.ts:159-163` · function · ×1 files · ×1 uses

```ts
export function taskFiles(deps: OpsDeps, task: Task): Promise<TaskFiles>
```

The rules of the current run, read once per run from the task's base.

**`taskLockPath`** · `src/task/tasks.ts:91-93` · function · ×1 files · ×1 uses

```ts
export function taskLockPath(id: string): string
```

**`taskLogPath`** · `src/task/tasks.ts:87-89` · function · ×1 files · ×1 uses

```ts
export function taskLogPath(id: string): string
```

Where the detached runner of a task writes its stdout and stderr.

**`taskSpan`** · `src/task/task-views.ts:280-283` · function · ×1 files · ×1 uses

```ts
export function taskSpan(view: TaskView): GraphSpan
```

From its launch to its last state entry while it rests (done, cancelled or blocked, not interrupted), else open.

**`tasksDir`** · `src/task/tasks.ts:78-80` · function · ×1 files · ×1 uses

```ts
export function tasksDir(): string
```

**`tellingDraft`** · `src/task/output-limits.ts:85-91` · function · ×1 files · ×1 uses

```ts
export function tellingDraft(telling: OutputTelling, settings: Settings)
```

The message that tells the agent, a user-role `custom_message` draft.

**`until`** · `src/task/core-test-kit.ts:516-522` · function · ×1 files · ×1 uses

```ts
export async function until(check: () => boolean | Promise<boolean>, timeoutMs = 30_000): Promise<void>
```

**`worktreeRefusal`** · `src/task/worktree-sync.ts:119-124` · function · ×1 files · ×1 uses

```ts
export function worktreeRefusal(tool: string, paths: readonly string[], cwd: string): string | null
```

Why the call of `tool` writing `paths` must not run: one lies outside the worktree `cwd`; null when it may.

**`worktreeSection`** · `src/task/ops.ts:107-110` · function · ×1 files · ×1 uses

```ts
export async function worktreeSection(cwd: string): Promise<string>
```

The task's worktree section of the coder's context: where its work goes.

**`writeCommitMessage`** · `src/task/commit-writer.ts:50-73` · function · ×1 files · ×1 uses

```ts
export async function writeCommitMessage(input: CommitWriterLaunch): Promise<CommitWriterRun>
```

One run of the committer on `input.diff`: its message, the launch it ran with and the usage of its messages.

**`writeFakePi`** · `src/task/core-test-kit.ts:340-344` · function · ×1 files · ×1 uses

```ts
export function writeFakePi(bin: string): void
```

Writes the fake `pi` into `bin` (put it first on PATH).
