# `src/agents`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                       | Description |
| ---------------------------------------------------------- | --- |
| [`agent-contexts.ts`](agents/agent-contexts.ts.md)         | Append-only context records per agent session: launch parts and first-answer cache share. |
| [`agent-roles.ts`](agents/agent-roles.ts.md)               | The one role table ROLES (contexts, tools, extension, plan value) from which every role list derives. |
| [`agent-runs.ts`](agents/agent-runs.ts.md)                 | Agent records: one jsonl line per agent launch per caller, plus the one session-file finder. |
| [`context-launcher.ts`](agents/context-launcher.ts.md)     | Renders a role's system prompt and first message from the role table and launcher inputs. |
| [`context-map.ts`](agents/context-map.ts.md)               | Builds the map parts of agents' launch contexts from repo-map, and the per-role view of them that map.agentView answers. |
| [`map-use.ts`](agents/map-use.ts.md)                       | Per-plan log of map deliveries, reads and writes (map-use.jsonl) and the plan's cached map report. |
| [`metrics.ts`](agents/metrics.ts.md)                       | The one home of cost, time and count derivations over agent runs and task facts (contract `metrics`). |
| [`prompts.ts`](agents/prompts.ts.md)                       | The factory's prompt fragments per role (read-only roles' texts read from their role files) and the scout report spec. |
| [`role-child.ts`](agents/role-child.ts.md)                 | Runs every read-only role child in a leased pi-slot, as a t3 thread or on Pi, restoring any edit. |
| [`scout-runner.ts`](agents/scout-runner.ts.md)             | Detached runner of one scout: queue slot, role child in a pi-slot at the snapshot, report.md with MEMORY section. |
| [`scouts.ts`](agents/scouts.ts.md)                         | Scout domain: declaration/state log, detached job, view, cancel, join-by-concern, send with folder snapshot. |
| [`session-figures.ts`](agents/session-figures.ts.md)       | An agent's figures from the entries of its Pi session files (contract `agent-table`), without I/O. |
| [`tool-server-runner.ts`](agents/tool-server-runner.ts.md) | The machine-wide tool server: `bun tool-server-runner.ts`, started on demand by its client (`tool-server.ts`) with… |
| [`tool-server.ts`](agents/tool-server.ts.md)               | The client of the machine-wide tool server (`tool-server-runner.ts`): the MCP server under the name `factory` that… |
| [`wave-flow.ts`](agents/wave-flow.ts.md)                   | How a wave's time flowed between its tasks and agents (contract agent-table `WaveFlow`), pure over spans in ms since… |

## Imports from

- [`src/`](../src.md)
- [`src/base/`](base.md)
- [`src/pi/`](pi.md)
- [`src/pool/`](pool.md)
- [`src/task/`](task.md)

## Imported by

- [`scripts/`](../scripts.md)
- [`src/`](../src.md)
- [`src/actions/`](actions.md)
- [`src/notify/`](notify.md)
- [`src/pi/`](pi.md)
- [`src/plan/`](plan.md)
- [`src/pool/`](pool.md)
- [`src/stats/`](stats.md)
- [`src/task/`](task.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`sessionFile`](agents/agent-runs.ts.md#interface-sessionFile) | function | ×11 | ×16 | The session's file `&lt;time>_&lt;id>.jsonl` in its dir, null before it exists. | `src/agents/agent-runs.ts:75-78` |
| [`ScoutView`](agents/scouts.ts.md#interface-ScoutView) | interface | ×7 | ×18 | A scout as clients see it. `running`: its runner lives. `interrupted`: not final, its runner gone. | `src/agents/scouts.ts:84-99` |
| [`sumKnown`](agents/metrics.ts.md#interface-sumKnown) | function | ×7 | ×15 | The sum of the known values; null when none is known. | `src/agents/metrics.ts:62-65` |
| [`AGENT_ROLE_ENV`](agents/agent-roles.ts.md#interface-AGENT_ROLE_ENV) | constant | ×6 | ×11 |  | `src/agents/agent-roles.ts:269` |
| [`AgentRole`](agents/agent-roles.ts.md#interface-AgentRole) | type | ×6 | ×11 |  | `src/agents/agent-roles.ts:207` |
| [`ROLES`](agents/agent-roles.ts.md#interface-ROLES) | constant | ×6 | ×10 |  | `src/agents/agent-roles.ts:99-205` |
| [`cost`](agents/metrics.ts.md#interface-cost) | function | ×6 | ×16 | The runs' known costs summed; null when none is known. A run of unknown usage is never summed as 0: `unknownRuns` names… | `src/agents/metrics.ts:78-80` |
| [`compose`](agents/context-launcher.ts.md#interface-compose) | function | ×5 | ×5 | The `role`'s system prompt and first message from `inputs`, and their parts. | `src/agents/context-launcher.ts:138-148` |
| [`readAgentRecords`](agents/agent-runs.ts.md#interface-readAgentRecords) | function | ×5 | ×7 | The caller's records in file order; none without a log. | `src/agents/agent-runs.ts:37-39` |
| [`recordMapUse`](agents/map-use.ts.md#interface-recordMapUse) | function | ×5 | ×8 | Append `uses` to `plan`'s log, one append per role; nothing without a plan or its store folder. | `src/agents/map-use.ts:54-63` |
| [`AgentCaller`](agents/agent-runs.ts.md#interface-AgentCaller) | type | ×4 | ×7 | `id`: the task's, the wave's, the session's, or the plan's store (null for a caller without one: the CLI). | `src/agents/agent-runs.ts:18` |
| [`MapReport`](agents/map-use.ts.md#interface-MapReport) | type | ×4 | ×8 | The plan's use of the repository map (contract plans-report). | `src/agents/map-use.ts:80-88` |
| [`ToolRole`](agents/agent-roles.ts.md#interface-ToolRole) | type | ×4 | ×9 | A role that sees tools: an agent role, or the user's own pi. | `src/agents/agent-roles.ts:214` |
| [`callUsage`](agents/metrics.ts.md#interface-callUsage) | function | ×4 | ×4 | The usage of the model call `entry` holds, null for any other entry. | `src/agents/metrics.ts:31-33` |
| [`deliveredUses`](agents/context-map.ts.md#interface-deliveredUses) | function | ×4 | ×4 | The `delivered` lines of a launch context's map, for `recordMapUse`. | `src/agents/context-map.ts:44-46` |
| [`runsUsage`](agents/metrics.ts.md#interface-runsUsage) | function | ×4 | ×5 | The known usages summed; null when none is known. | `src/agents/metrics.ts:73-75` |
| [`unknownRuns`](agents/metrics.ts.md#interface-unknownRuns) | function | ×4 | ×4 | The runs whose usage is unknown, named. | `src/agents/metrics.ts:83-85` |
| [`AGENT_ROLES`](agents/agent-roles.ts.md#interface-AGENT_ROLES) | constant | ×3 | ×6 |  | `src/agents/agent-roles.ts:208` |
| [`AgentRecord`](agents/agent-runs.ts.md#interface-AgentRecord) | type | ×3 | ×4 | `handle`: `&lt;type>:&lt;id>` (`contexts.get`'s handle); `at`: the launch, ISO. | `src/agents/agent-runs.ts:20` |
| [`CHARS_PER_TOKEN`](agents/agent-contexts.ts.md#interface-CHARS_PER_TOKEN) | constant | ×3 | ×3 | Estimated characters per token: the factory's one token estimate, no tokenizer runs. | `src/agents/agent-contexts.ts:13` |
| [`ComposedPrompt`](agents/role-child.ts.md#interface-ComposedPrompt) | type | ×3 | ×5 | A composed message and its volatile parts, to record with the launch. | `src/agents/role-child.ts:204` |
| [`agentSessionIds`](agents/agent-runs.ts.md#interface-agentSessionIds) | function | ×3 | ×4 | The Pi session ids of the distinct sessions of `handle`, oldest first. | `src/agents/agent-runs.ts:57-59` |
| [`cancelScouts`](agents/scouts.ts.md#interface-cancelScouts) | function | ×3 | ×4 | Cancels every scout of `caller` that has not ended (a cancelled task or wave). | `src/agents/scouts.ts:318-320` |
| [`composedPrompt`](agents/role-child.ts.md#interface-composedPrompt) | constant | ×3 | ×3 |  | `src/agents/role-child.ts:206` |
| [`isProbe`](agents/session-figures.ts.md#interface-isProbe) | function | ×3 | ×3 | Whether a failed result only probed: a bash command that exited 1 printing nothing (a grep without a match, `test`), an… | `src/agents/session-figures.ts:41-48` |
| [`latestSessionFile`](agents/agent-runs.ts.md#interface-latestSessionFile) | function | ×3 | ×3 | The file of the latest session the records of `handle` name, null before its launch. | `src/agents/agent-runs.ts:81-84` |
| [`runRoleChild`](agents/role-child.ts.md#interface-runRoleChild) | function | ×3 | ×4 | A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early. | `src/agents/role-child.ts:181-188` |
| [`scoutView`](agents/scouts.ts.md#interface-scoutView) | function | ×3 | ×4 | The scout's view; `usage.cost` in dollars, unrounded. | `src/agents/scouts.ts:276-297` |
| [`withRoleSlot`](agents/role-child.ts.md#interface-withRoleSlot) | function | ×3 | ×3 | Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued. `run` gets the… | `src/agents/role-child.ts:159-173` |
| [`CACHE_RETENTION`](agents/agent-roles.ts.md#interface-CACHE_RETENTION) | constant | ×2 | ×3 | The one cache retention of every agent's pi. | `src/agents/agent-roles.ts:273` |
| [`Kept`](agents/metrics.ts.md#interface-Kept) | interface | ×2 | ×4 | A final wave's kept record: its runs and task facts, not sums, and its table. `began`: its start event, else its… | `src/agents/metrics.ts:50-56` |
| [`SCOUT_COMMIT_ENV`](agents/scouts.ts.md#interface-SCOUT_COMMIT_ENV) | constant | ×2 | ×2 |  | `src/agents/scouts.ts:49` |
| [`SCOUT_DIR_ENV`](agents/scouts.ts.md#interface-SCOUT_DIR_ENV) | constant | ×2 | ×2 | The scout child's environment: its directory, its map's store and the commit it stamps facts with. | `src/agents/scouts.ts:47` |
| [`SCOUT_ID_ENV`](agents/scouts.ts.md#interface-SCOUT_ID_ENV) | constant | ×2 | ×3 | Set on a scout's runner and child: a scout starts no scout. | `src/agents/scouts.ts:45` |
| [`SCOUT_MAP_STORE_ENV`](agents/scouts.ts.md#interface-SCOUT_MAP_STORE_ENV) | constant | ×2 | ×3 |  | `src/agents/scouts.ts:48` |
| [`factParts`](agents/context-launcher.ts.md#interface-factParts) | function | ×2 | ×2 | Recorded context parts as run-fact parts, each in exactly one kind. | `src/agents/context-launcher.ts:125-127` |
| [`fiveNumbers`](agents/metrics.ts.md#interface-fiveNumbers) | function | ×2 | ×8 | Min, quartiles and max of `values`, quartiles interpolated at (n − 1) × p of the sorted values; null for none. | `src/agents/metrics.ts:174-184` |
| [`goalMap`](agents/context-map.ts.md#interface-goalMap) | function | ×2 | ×2 | The map of a goal: the index with files and the `full` views of the directories the goal names (a path token that is a… | `src/agents/context-map.ts:167-182` |
| [`known`](agents/metrics.ts.md#interface-known) | function | ×2 | ×7 |  | `src/agents/metrics.ts:169-171` |
| [`readThreadRecord`](agents/tool-server.ts.md#interface-readThreadRecord) | function | ×2 | ×2 | The thread record of the engine session; null when it has none. | `src/agents/tool-server.ts:66-72` |
| [`realPath`](agents/scouts.ts.md#interface-realPath) | function | ×2 | ×2 | `path` with its symlinks resolved; as given (absolute) when it does not exist. | `src/agents/scouts.ts:357-363` |
| [`recordAgentLaunch`](agents/agent-runs.ts.md#interface-recordAgentLaunch) | function | ×2 | ×2 | Appends the record with one write, so launches from different processes never tear a line. | `src/agents/agent-runs.ts:31-34` |
| [`recordContext`](agents/agent-contexts.ts.md#interface-recordContext) | function | ×2 | ×3 | Appends `entry` to the session's context record; append only, since launcher and plugin write from different processes. | `src/agents/agent-contexts.ts:39-42` |
| [`scoutDirs`](agents/scouts.ts.md#interface-scoutDirs) | function | ×2 | ×2 |  | `src/agents/scouts.ts:118-125` |
| [`sessionRecords`](agents/agent-runs.ts.md#interface-sessionRecords) | function | ×2 | ×2 | The first record of each distinct session, in order: a rerun or follow-up appends a record of the same session. | `src/agents/agent-runs.ts:42-49` |
| [`sumFigures`](agents/session-figures.ts.md#interface-sumFigures) | function | ×2 | ×2 | Several agents' figures as one, `peakContext` the largest; null for none. | `src/agents/session-figures.ts:180-199` |
| [`taskCost`](agents/metrics.ts.md#interface-taskCost) | function | ×2 | ×2 |  | `src/agents/metrics.ts:108-110` |
| [`taskCount`](agents/metrics.ts.md#interface-taskCount) | function | ×2 | ×3 | Done tasks, and every task but the cancelled ones: the one rule for a look and a kept record alike. | `src/agents/metrics.ts:99-101` |
| [`taskMap`](agents/context-map.ts.md#interface-taskMap) | function | ×2 | ×2 | The map of a task's `paths` (repository-relative files or directories; none = the root): the index of directories and… | `src/agents/context-map.ts:98-102` |
| [`AgentContext`](agents/agent-contexts.ts.md#interface-AgentContext) | type | ×1 | ×3 | One launch of an agent session with its parts; `cacheShare` null until answered or without input tokens. | `src/agents/agent-contexts.ts:29` |
| [`AgentSession`](agents/agent-contexts.ts.md#interface-AgentSession) | type | ×1 | ×1 | An agent's Pi session: its folder and session id. | `src/agents/agent-contexts.ts:32` |
| [`ContextInputs`](agents/context-launcher.ts.md#interface-ContextInputs) | type | ×1 | ×1 |  | `src/agents/context-launcher.ts:57` |
| [`ContextPartRecord`](agents/agent-contexts.ts.md#interface-ContextPartRecord) | type | ×1 | ×1 | One rendered part of an agent's first context, as the agent got it. | `src/agents/agent-contexts.ts:16` |
| [`DeliveredOverview`](agents/context-map.ts.md#interface-DeliveredOverview) | type | ×1 | ×1 |  | `src/agents/context-map.ts:37` |
| [`DoneTasks`](agents/metrics.ts.md#interface-DoneTasks) | type | ×1 | ×4 | Done tasks summed: how many, their own cost (dollars) and time (ms); a sum with an unknown member is null. | `src/agents/metrics.ts:113` |
| [`FILE_CHANGE_TOOLS`](agents/session-figures.ts.md#interface-FILE_CHANGE_TOOLS) | constant | ×1 | ×1 | The tools whose call changes a file. | `src/agents/session-figures.ts:19` |
| [`FlowState`](agents/wave-flow.ts.md#interface-FlowState) | type | ×1 | ×3 |  | `src/agents/wave-flow.ts:13` |
| [`FlowTask`](agents/wave-flow.ts.md#interface-FlowTask) | interface | ×1 | ×2 |  | `src/agents/wave-flow.ts:14-19` |
| [`MapContext`](agents/context-map.ts.md#interface-MapContext) | type | ×1 | ×2 | The map parts of a launch context and the overviews they hold. | `src/agents/context-map.ts:39` |
| [`MapUse`](agents/map-use.ts.md#interface-MapUse) | type | ×1 | ×1 |  | `src/agents/map-use.ts:32-35` |
| [`MapUseEntry`](agents/map-use.ts.md#interface-MapUseEntry) | type | ×1 | ×1 |  | `src/agents/map-use.ts:36` |
| [`NoteOutcome`](agents/map-use.ts.md#interface-NoteOutcome) | type | ×1 | ×2 |  | `src/agents/map-use.ts:30` |
| [`PlanScout`](agents/scouts.ts.md#interface-PlanScout) | type | ×1 | ×1 | A scout started for a plan, whoever started it. | `src/agents/scouts.ts:335` |
| [`PlanTasks`](agents/metrics.ts.md#interface-PlanTasks) | type | ×1 | ×1 | A plan as `perTask` reads it: its done tasks, its whole cost (dollars) and its duration (ms). | `src/agents/metrics.ts:127` |
| [`RoleLaunch`](agents/role-child.ts.md#interface-RoleLaunch) | interface | ×1 | ×1 | A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change. | `src/agents/role-child.ts:72-104` |
| [`RoleRow`](agents/agent-roles.ts.md#interface-RoleRow) | interface | ×1 | ×1 | - `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as | `src/agents/agent-roles.ts:50-57` |
| [`RoleRun`](agents/role-child.ts.md#interface-RoleRun) | interface | ×1 | ×2 | A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).… | `src/agents/role-child.ts:130-137` |
| [`SCOUT_LENGTHS`](agents/scouts.ts.md#interface-SCOUT_LENGTHS) | constant | ×1 | ×1 | How long a scout's report may be; each has its budget text (`SCOUT_REPORT_BUDGETS`). | `src/agents/scouts.ts:58` |
| [`SCOUT_MEMORY_SECTION`](agents/prompts.ts.md#interface-SCOUT_MEMORY_SECTION) | constant | ×1 | ×1 | The report's last section, appended by the scout runner from its written log, never asked of the model. | `src/agents/prompts.ts:132` |
| [`SCOUT_REPORT_HEAD_COUNT`](agents/prompts.ts.md#interface-SCOUT_REPORT_HEAD_COUNT) | constant | ×1 | ×2 |  | `src/agents/prompts.ts:130` |
| [`SCOUT_REPORT_SECTIONS`](agents/prompts.ts.md#interface-SCOUT_REPORT_SECTIONS) | constant | ×1 | ×2 | The scout report's sections in order, as `PROMPT_SCOUT` asks for them. The first `SCOUT_REPORT_HEAD_COUNT` form its… | `src/agents/prompts.ts:127` |
| [`SUPERVISOR_SCOUT_TIERS`](agents/scouts.ts.md#interface-SUPERVISOR_SCOUT_TIERS) | constant | ×1 | ×1 | The tiers the supervisor may pick for its scouts. | `src/agents/scouts.ts:366` |
| [`SUPERVISOR_TOOLS`](agents/agent-roles.ts.md#interface-SUPERVISOR_TOOLS) | constant | ×1 | ×1 | The user's own pi: it loads the plugin directly, without the visibility filter. The rest is reached by `help {about}`… | `src/agents/agent-roles.ts:221-259` |
| [`Span`](agents/wave-flow.ts.md#interface-Span) | type | ×1 | ×2 |  | `src/agents/wave-flow.ts:12` |
| [`TaskFact`](agents/metrics.ts.md#interface-TaskFact) | interface | ×1 | ×1 | A task's fact: `time` from its first state to done (or to its last state), all states, ms; `pending`: never started. | `src/agents/metrics.ts:41-47` |
| [`VISIBILITY_TOOL`](agents/agent-roles.ts.md#interface-VISIBILITY_TOOL) | constant | ×1 | ×4 |  | `src/agents/agent-roles.ts:270` |
| [`addDoneTasks`](agents/metrics.ts.md#interface-addDoneTasks) | function | ×1 | ×1 | Several waves' done tasks as one. | `src/agents/metrics.ts:122-124` |
| [`agentMapView`](agents/context-map.ts.md#interface-agentMapView) | function | ×1 | ×1 | What a launch of `role` sees of the map at HEAD: the parts every launch holds (`always`: goalMap's index with files, or… | `src/agents/context-map.ts:135-155` |
| [`agentSessions`](agents/agent-runs.ts.md#interface-agentSessions) | function | ×1 | ×1 | The distinct sessions the records of `handle` name, in order of their first launch. | `src/agents/agent-runs.ts:52-54` |
| [`byType`](agents/metrics.ts.md#interface-byType) | function | ×1 | ×1 | The runs by type, in the order of each type's first run. | `src/agents/metrics.ts:88-96` |
| [`callerKey`](agents/agent-runs.ts.md#interface-callerKey) | function | ×1 | ×1 | The caller's file and directory name: `&lt;kind>-&lt;id URI-encoded>` (`none` for a caller without id). | `src/agents/agent-runs.ts:23-25` |
| [`contextPart`](agents/agent-contexts.ts.md#interface-contextPart) | function | ×1 | ×1 |  | `src/agents/agent-contexts.ts:18-20` |
| [`directoryOverviewState`](agents/map-use.ts.md#interface-directoryOverviewState) | function | ×1 | ×1 | A map view's `DirectoryState` as this log records it. | `src/agents/map-use.ts:26-28` |
| [`directoryPath`](agents/scouts.ts.md#interface-directoryPath) | function | ×1 | ×2 | `path` as repo-map's DirectoryPath: no leading `./`, no trailing `/`; `.` is the root (""). | `src/agents/scouts.ts:37-40` |
| [`doneTasks`](agents/metrics.ts.md#interface-doneTasks) | function | ×1 | ×2 | The done ones of `tasks`, summed. | `src/agents/metrics.ts:116-119` |
| [`extensionArgs`](agents/agent-roles.ts.md#interface-extensionArgs) | function | ×1 | ×1 | The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes. | `src/agents/agent-roles.ts:293-296` |
| [`handleRecords`](agents/agent-runs.ts.md#interface-handleRecords) | function | ×1 | ×1 | Every record of the agent `&lt;type>:&lt;id>`, `id` its own or a unique prefix of it, over every caller's log; none without a… | `src/agents/agent-runs.ts:65-72` |
| [`isCommandExitResult`](agents/session-figures.ts.md#interface-isCommandExitResult) | function | ×1 | ×1 | Whether a failed result is a bash command that ran and exited non-zero: its result, not a failure; 126/127 (not run)… | `src/agents/session-figures.ts:26-30` |
| [`modelCall`](agents/metrics.ts.md#interface-modelCall) | function | ×1 | ×2 | The record of the model call `entry` holds (its `usage`, `provider`, `model`): the message's or the `usage` entry's;… | `src/agents/metrics.ts:23-28` |
| [`outputBeforeFirstFileChange`](agents/session-figures.ts.md#interface-outputBeforeFirstFileChange) | function | ×1 | ×1 | The output tokens of the model calls before the first call that changes a file (its own excluded); all of them without… | `src/agents/session-figures.ts:167-177` |
| [`pageOrNull`](agents/context-map.ts.md#interface-pageOrNull) | function | ×1 | ×1 | The page of `directory`, null when it is no directory of the tree at the commit. | `src/agents/context-map.ts:49-56` |
| [`perTask`](agents/metrics.ts.md#interface-perTask) | function | ×1 | ×1 | `plans`: newest first. | `src/agents/metrics.ts:130-143` |
| [`planScouts`](agents/scouts.ts.md#interface-planScouts) | function | ×1 | ×1 | Every scout of `plan` (its store), oldest first. | `src/agents/scouts.ts:338-350` |
| [`rateLimitError`](agents/role-child.ts.md#interface-rateLimitError) | function | ×1 | ×2 | The provider's rate-limit error that ended the child's run, null when its run did not end on one. | `src/agents/role-child.ts:107-113` |
| [`readAgentContexts`](agents/agent-contexts.ts.md#interface-readAgentContexts) | function | ×1 | ×1 | The session's launches in file order; lines before any launch are skipped. | `src/agents/agent-contexts.ts:45-62` |
| [`readMapReport`](agents/map-use.ts.md#interface-readMapReport) | function | ×1 | ×1 | The map report last written for `store`; null before any. | `src/agents/map-use.ts:93-96` |
| [`readMapUse`](agents/map-use.ts.md#interface-readMapUse) | function | ×1 | ×1 | The uses of `plan`, oldest first. | `src/agents/map-use.ts:66-77` |
| [`readScout`](agents/scouts.ts.md#interface-readScout) | function | ×1 | ×1 |  | `src/agents/scouts.ts:231-235` |
| [`recordScoutState`](agents/scouts.ts.md#interface-recordScoutState) | function | ×1 | ×2 | Sets the scout's state unless it is final already; a stale read is read again. | `src/agents/scouts.ts:198-218` |
| [`roleTools`](agents/agent-roles.ts.md#interface-roleTools) | function | ×1 | ×1 | The tools and `factory` actions a role may use. | `src/agents/agent-roles.ts:262-267` |
| [`scoutDir`](agents/scouts.ts.md#interface-scoutDir) | function | ×1 | ×1 |  | `src/agents/scouts.ts:105-107` |
| [`scoutDirOf`](agents/scouts.ts.md#interface-scoutDirOf) | function | ×1 | ×1 | The folder of the scout whose id is `id` or starts with it. | `src/agents/scouts.ts:454-456` |
| [`scoutTier`](agents/scouts.ts.md#interface-scoutTier) | function | ×1 | ×1 | The tier `tier` a scout of a `caller` runs on; undefined: the `scout` role's. | `src/agents/scouts.ts:370-375` |
| [`scoutsDir`](agents/scouts.ts.md#interface-scoutsDir) | function | ×1 | ×1 |  | `src/agents/scouts.ts:101-103` |
| [`sendScout`](agents/scouts.ts.md#interface-sendScout) | function | ×1 | ×1 | The scout for `request`: the one of its repository's map working on the concern (joined), else a new one. `dir`: the… | `src/agents/scouts.ts:428-451` |
| [`sessionFigures`](agents/session-figures.ts.md#interface-sessionFigures) | function | ×1 | ×1 | The figures of one or several sessions' entries, concatenated. | `src/agents/session-figures.ts:75-89` |
| [`taskUsage`](agents/metrics.ts.md#interface-taskUsage) | function | ×1 | ×1 | A task's whole usage: its own run and its scouts' (the runs of its id) and its review records (contract review-records). | `src/agents/metrics.ts:104-106` |
| [`threadRecordPath`](agents/tool-server.ts.md#interface-threadRecordPath) | function | ×1 | ×1 |  | `src/agents/tool-server.ts:61-63` |
| [`visibleTools`](agents/agent-roles.ts.md#interface-visibleTools) | function | ×1 | ×1 | The subset of `loaded` that the role's model sees; the configured hidden tools never. | `src/agents/agent-roles.ts:283-290` |
| [`waitForScout`](agents/scouts.ts.md#interface-waitForScout) | function | ×1 | ×1 | Waits until the scout in `dir` ended or was interrupted, 15 minutes at the latest. | `src/agents/scouts.ts:385-393` |
| [`waveFlow`](agents/wave-flow.ts.md#interface-waveFlow) | function | ×1 | ×1 |  | `src/agents/wave-flow.ts:30-39` |
| [`waveTime`](agents/metrics.ts.md#interface-waveTime) | function | ×1 | ×1 | Where the wave's wall time went. `tasks`: each started task's time by state (`spentUntil`). The wave's `reviewing` and… | `src/agents/metrics.ts:152-167` |
| [`writeMapReport`](agents/map-use.ts.md#interface-writeMapReport) | function | ×1 | ×1 |  | `src/agents/map-use.ts:98-100` |
| [`writeScoutDeclaration`](agents/scouts.ts.md#interface-writeScoutDeclaration) | function | ×1 | ×1 |  | `src/agents/scouts.ts:170-177` |
| [`writtenLog`](agents/scouts.ts.md#interface-writtenLog) | function | ×1 | ×2 | The log of the scout's map writes, one item per accepted overview or note and per confirmed note path. | `src/agents/scouts.ts:254-256` |

**`sessionFile`** · `src/agents/agent-runs.ts:75-78` · function · ×11 files · ×16 uses

```ts
export async function sessionFile(session: AgentSession): Promise<string | null>
```

The session's file `<time>_<id>.jsonl` in its dir, null before it exists.

**`ScoutView`** · `src/agents/scouts.ts:84-99` · interface · ×7 files · ×18 uses

```ts
export interface ScoutView extends Omit<ScoutDeclaration, "cwd">
```

A scout as clients see it. `running`: its runner lives. `interrupted`: not final, its runner gone.

**`sumKnown`** · `src/agents/metrics.ts:62-65` · function · ×7 files · ×15 uses

```ts
export function sumKnown(values: readonly (number | null)[]): number | null
```

The sum of the known values; null when none is known.

**`AGENT_ROLE_ENV`** · `src/agents/agent-roles.ts:269` · constant · ×6 files · ×11 uses

```ts
export const AGENT_ROLE_ENV
```

**`AgentRole`** · `src/agents/agent-roles.ts:207` · type · ×6 files · ×11 uses

```ts
export type AgentRole
```

**`ROLES`** · `src/agents/agent-roles.ts:99-205` · constant · ×6 files · ×10 uses

```ts
export const ROLES
```

**`cost`** · `src/agents/metrics.ts:78-80` · function · ×6 files · ×16 uses

```ts
export function cost(runs: readonly Pick<AgentRun, "usage">[]): number | null
```

The runs' known costs summed; null when none is known. A run of unknown usage is never summed as 0: `unknownRuns` names it.

**`compose`** · `src/agents/context-launcher.ts:138-148` · function · ×5 files · ×5 uses

```ts
export async function compose(role: ContextRole, inputs: ContextInputs): Promise<{ system: string; first: string; parts: ContextPartRecord[] }>
```

The `role`'s system prompt and first message from `inputs`, and their parts.

**`readAgentRecords`** · `src/agents/agent-runs.ts:37-39` · function · ×5 files · ×7 uses

```ts
export async function readAgentRecords(caller: AgentCaller): Promise<AgentRecord[]>
```

The caller's records in file order; none without a log.

**`recordMapUse`** · `src/agents/map-use.ts:54-63` · function · ×5 files · ×8 uses

```ts
export async function recordMapUse(plan: string | null, uses: readonly MapUse[]): Promise<void>
```

Append `uses` to `plan`'s log, one append per role; nothing without a plan or its store folder.

**`AgentCaller`** · `src/agents/agent-runs.ts:18` · type · ×4 files · ×7 uses

```ts
export type AgentCaller
```

`id`: the task's, the wave's, the session's, or the plan's store (null for a caller without one: the CLI).

**`MapReport`** · `src/agents/map-use.ts:80-88` · type · ×4 files · ×8 uses

```ts
export type MapReport
```

The plan's use of the repository map (contract plans-report).

**`ToolRole`** · `src/agents/agent-roles.ts:214` · type · ×4 files · ×9 uses

```ts
export type ToolRole
```

A role that sees tools: an agent role, or the user's own pi.

**`callUsage`** · `src/agents/metrics.ts:31-33` · function · ×4 files · ×4 uses

```ts
export function callUsage(entry: Entry): Usage | null
```

The usage of the model call `entry` holds, null for any other entry.

**`deliveredUses`** · `src/agents/context-map.ts:44-46` · function · ×4 files · ×4 uses

```ts
export function deliveredUses(delivered: readonly DeliveredOverview[], role: AgentRole, session: string): MapUse[]
```

The `delivered` lines of a launch context's map, for `recordMapUse`.

**`runsUsage`** · `src/agents/metrics.ts:73-75` · function · ×4 files · ×5 uses

```ts
export function runsUsage(runs: readonly { usage: Usage | null }[]): Usage | null
```

The known usages summed; null when none is known.

**`unknownRuns`** · `src/agents/metrics.ts:83-85` · function · ×4 files · ×4 uses

```ts
export function unknownRuns(runs: readonly Pick<AgentRun, "id" | "usage">[]): Unknown[]
```

The runs whose usage is unknown, named.

**`AGENT_ROLES`** · `src/agents/agent-roles.ts:208` · constant · ×3 files · ×6 uses

```ts
export const AGENT_ROLES
```

**`AgentRecord`** · `src/agents/agent-runs.ts:20` · type · ×3 files · ×4 uses

```ts
export type AgentRecord
```

`handle`: `<type>:<id>` (`contexts.get`'s handle); `at`: the launch, ISO.

**`CHARS_PER_TOKEN`** · `src/agents/agent-contexts.ts:13` · constant · ×3 files · ×3 uses

```ts
export const CHARS_PER_TOKEN
```

Estimated characters per token: the factory's one token estimate, no tokenizer runs.

**`ComposedPrompt`** · `src/agents/role-child.ts:204` · type · ×3 files · ×5 uses

```ts
export type ComposedPrompt
```

A composed message and its volatile parts, to record with the launch.

**`agentSessionIds`** · `src/agents/agent-runs.ts:57-59` · function · ×3 files · ×4 uses

```ts
export function agentSessionIds(records: readonly AgentRecord[], handle: string): string[]
```

The Pi session ids of the distinct sessions of `handle`, oldest first.

**`cancelScouts`** · `src/agents/scouts.ts:318-320` · function · ×3 files · ×4 uses

```ts
export async function cancelScouts(caller: AgentCaller): Promise<void>
```

Cancels every scout of `caller` that has not ended (a cancelled task or wave).

**`composedPrompt`** · `src/agents/role-child.ts:206` · constant · ×3 files · ×3 uses

```ts
export const composedPrompt
```

**`isProbe`** · `src/agents/session-figures.ts:41-48` · function · ×3 files · ×3 uses

```ts
export function isProbe(toolName: string, text: string): boolean
```

Whether a failed result only probed: a bash command that exited 1 printing nothing (a grep without a match, `test`),
an `ls`/`cat` of a missing path, or a read of a missing file. Its error text must hold the bash exit status line.

**`latestSessionFile`** · `src/agents/agent-runs.ts:81-84` · function · ×3 files · ×3 uses

```ts
export async function latestSessionFile(records: readonly AgentRecord[], handle: string): Promise<string | null>
```

The file of the latest session the records of `handle` name, null before its launch.

**`runRoleChild`** · `src/agents/role-child.ts:181-188` · function · ×3 files · ×4 uses

```ts
export async function runRoleChild(role: ReadOnlyRole, input: RoleLaunch): Promise<RoleRun | null>
```

A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early.
- A run that ends on a rate limit runs again in the same session and slot after a growing wait; after
  `RATE_LIMIT_RETRIES` the last run is answered as it is
- Null: cancelled between runs

**`scoutView`** · `src/agents/scouts.ts:276-297` · function · ×3 files · ×4 uses

```ts
export async function scoutView(dir: string): Promise<ScoutView>
```

The scout's view; `usage.cost` in dollars, unrounded.

**`withRoleSlot`** · `src/agents/role-child.ts:159-173` · function · ×3 files · ×3 uses

```ts
export async function withRoleSlot<T>(request: RoleSlotRequest, run: (slot: PiSlot, folder: string) => Promise<T>): Promise<T | null>
```

Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued.
`run` gets the folder its prompts name and read: the request's session folder, else the slot's.

**`CACHE_RETENTION`** · `src/agents/agent-roles.ts:273` · constant · ×2 files · ×3 uses

```ts
export const CACHE_RETENTION: "short" | "long"
```

The one cache retention of every agent's pi.

**`Kept`** · `src/agents/metrics.ts:50-56` · interface · ×2 files · ×4 uses

```ts
export interface Kept
```

A final wave's kept record: its runs and task facts, not sums, and its table. `began`: its start event, else its declaration; `ended`: its final stage.

**`SCOUT_COMMIT_ENV`** · `src/agents/scouts.ts:49` · constant · ×2 files · ×2 uses

```ts
export const SCOUT_COMMIT_ENV
```

**`SCOUT_DIR_ENV`** · `src/agents/scouts.ts:47` · constant · ×2 files · ×2 uses

```ts
export const SCOUT_DIR_ENV
```

The scout child's environment: its directory, its map's store and the commit it stamps facts with.

**`SCOUT_ID_ENV`** · `src/agents/scouts.ts:45` · constant · ×2 files · ×3 uses

```ts
export const SCOUT_ID_ENV
```

Set on a scout's runner and child: a scout starts no scout.

**`SCOUT_MAP_STORE_ENV`** · `src/agents/scouts.ts:48` · constant · ×2 files · ×3 uses

```ts
export const SCOUT_MAP_STORE_ENV
```

**`factParts`** · `src/agents/context-launcher.ts:125-127` · function · ×2 files · ×2 uses

```ts
export function factParts(parts: readonly ContextPartRecord[]): PromptPartInput[]
```

Recorded context parts as run-fact parts, each in exactly one kind.

**`fiveNumbers`** · `src/agents/metrics.ts:174-184` · function · ×2 files · ×8 uses

```ts
export function fiveNumbers(values: readonly number[]): FiveNumbers | null
```

Min, quartiles and max of `values`, quartiles interpolated at (n − 1) × p of the sorted values; null for none.

**`goalMap`** · `src/agents/context-map.ts:167-182` · function · ×2 files · ×2 uses

```ts
export async function goalMap(dir: string, goal: string, commit?: string): Promise<MapContext>
```

The map of a goal: the index with files and the `full` views of the directories the goal names (a path token that
is a directory of the map, else its dirname when that is one), in order of first mention, each once.

**`known`** · `src/agents/metrics.ts:169-171` · function · ×2 files · ×7 uses

```ts
export function known(values: readonly (number | null)[]): number[]
```

**`readThreadRecord`** · `src/agents/tool-server.ts:66-72` · function · ×2 files · ×2 uses

```ts
export async function readThreadRecord(session: string): Promise<ThreadRecord | null>
```

The thread record of the engine session; null when it has none.

**`realPath`** · `src/agents/scouts.ts:357-363` · function · ×2 files · ×2 uses

```ts
export function realPath(path: string): string
```

`path` with its symlinks resolved; as given (absolute) when it does not exist.

**`recordAgentLaunch`** · `src/agents/agent-runs.ts:31-34` · function · ×2 files · ×2 uses

```ts
export async function recordAgentLaunch(record: AgentRecord): Promise<void>
```

Appends the record with one write, so launches from different processes never tear a line.

**`recordContext`** · `src/agents/agent-contexts.ts:39-42` · function · ×2 files · ×3 uses

```ts
export async function recordContext(session: AgentSession, entry: ContextEntry): Promise<void>
```

Appends `entry` to the session's context record; append only, since launcher and plugin write from different processes.

**`scoutDirs`** · `src/agents/scouts.ts:118-125` · function · ×2 files · ×2 uses

```ts
export async function scoutDirs(caller?: AgentCaller): Promise<string[]>
```

**`sessionRecords`** · `src/agents/agent-runs.ts:42-49` · function · ×2 files · ×2 uses

```ts
export function sessionRecords(records: readonly AgentRecord[]): AgentRecord[]
```

The first record of each distinct session, in order: a rerun or follow-up appends a record of the same session.

**`sumFigures`** · `src/agents/session-figures.ts:180-199` · function · ×2 files · ×2 uses

```ts
export function sumFigures(figures: readonly SessionFigures[]): SessionFigures | null
```

Several agents' figures as one, `peakContext` the largest; null for none.

**`taskCost`** · `src/agents/metrics.ts:108-110` · function · ×2 files · ×2 uses

```ts
export function taskCost(runs: readonly Pick<AgentRun, "task" | "usage">[], reviews: readonly { usage: Usage | null }[], taskId: string): number | null
```

**`taskCount`** · `src/agents/metrics.ts:99-101` · function · ×2 files · ×3 uses

```ts
export function taskCount(tasks: readonly { state: State | "pending" }[]): { done: number; total: number }
```

Done tasks, and every task but the cancelled ones: the one rule for a look and a kept record alike.

**`taskMap`** · `src/agents/context-map.ts:98-102` · function · ×2 files · ×2 uses

```ts
export async function taskMap(dir: string, paths: readonly string[], commit?: string): Promise<MapContext>
```

The map of a task's `paths` (repository-relative files or directories; none = the root): the index of directories
and the `description` views of the task's directories; and the writer instructions.
- A path's directory: itself when it ends in `/` or is a directory, else its dirname; then its nearest ancestor that
  is a directory of the map, so a folder the task creates counts as its existing parent

**`AgentContext`** · `src/agents/agent-contexts.ts:29` · type · ×1 files · ×3 uses

```ts
export type AgentContext
```

One launch of an agent session with its parts; `cacheShare` null until answered or without input tokens.

**`AgentSession`** · `src/agents/agent-contexts.ts:32` · type · ×1 files · ×1 uses

```ts
export type AgentSession
```

An agent's Pi session: its folder and session id.

**`ContextInputs`** · `src/agents/context-launcher.ts:57` · type · ×1 files · ×1 uses

```ts
export type ContextInputs
```

**`ContextPartRecord`** · `src/agents/agent-contexts.ts:16` · type · ×1 files · ×1 uses

```ts
export type ContextPartRecord
```

One rendered part of an agent's first context, as the agent got it.

**`DeliveredOverview`** · `src/agents/context-map.ts:37` · type · ×1 files · ×1 uses

```ts
export type DeliveredOverview
```

**`DoneTasks`** · `src/agents/metrics.ts:113` · type · ×1 files · ×4 uses

```ts
export type DoneTasks
```

Done tasks summed: how many, their own cost (dollars) and time (ms); a sum with an unknown member is null.

**`FILE_CHANGE_TOOLS`** · `src/agents/session-figures.ts:19` · constant · ×1 files · ×1 uses

```ts
export const FILE_CHANGE_TOOLS: readonly string[]
```

The tools whose call changes a file.

**`FlowState`** · `src/agents/wave-flow.ts:13` · type · ×1 files · ×3 uses

```ts
export type FlowState
```

**`FlowTask`** · `src/agents/wave-flow.ts:14-19` · interface · ×1 files · ×2 uses

```ts
export interface FlowTask
```

**`MapContext`** · `src/agents/context-map.ts:39` · type · ×1 files · ×2 uses

```ts
export type MapContext
```

The map parts of a launch context and the overviews they hold.

**`MapUse`** · `src/agents/map-use.ts:32-35` · type · ×1 files · ×1 uses

```ts
export type MapUse
```

**`MapUseEntry`** · `src/agents/map-use.ts:36` · type · ×1 files · ×1 uses

```ts
export type MapUseEntry
```

**`NoteOutcome`** · `src/agents/map-use.ts:30` · type · ×1 files · ×2 uses

```ts
export type NoteOutcome
```

**`PlanScout`** · `src/agents/scouts.ts:335` · type · ×1 files · ×1 uses

```ts
export type PlanScout
```

A scout started for a plan, whoever started it.

**`PlanTasks`** · `src/agents/metrics.ts:127` · type · ×1 files · ×1 uses

```ts
export type PlanTasks
```

A plan as `perTask` reads it: its done tasks, its whole cost (dollars) and its duration (ms).

**`RoleLaunch`** · `src/agents/role-child.ts:72-104` · interface · ×1 files · ×1 uses

```ts
export interface RoleLaunch
```

A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change.

**`RoleRow`** · `src/agents/agent-roles.ts:50-57` · interface · ×1 files · ×1 uses

```ts
export interface RoleRow
```

- `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as
- `firstMessages`: the first message per context role: the role's own, plus a message kind where it differs
- `extension`: the factory extension module `pi/factory-agent.ts` runs for the role
- `planValue`: the agent value naming the role's plan store; without one, a coder kind's plan is its task's

**`RoleRun`** · `src/agents/role-child.ts:130-137` · interface · ×1 files · ×2 uses

```ts
export interface RoleRun
```

A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).
`isSystemPromptWritten`: the run (or a rate-limited run before it) wrote the system prompt file, so the child got it.
`handoff`: a thread turn's output, valid against its schema; null on Pi and for a turn that ended without one.

**`SCOUT_LENGTHS`** · `src/agents/scouts.ts:58` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_LENGTHS
```

How long a scout's report may be; each has its budget text (`SCOUT_REPORT_BUDGETS`).

**`SCOUT_MEMORY_SECTION`** · `src/agents/prompts.ts:132` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_MEMORY_SECTION
```

The report's last section, appended by the scout runner from its written log, never asked of the model.

**`SCOUT_REPORT_HEAD_COUNT`** · `src/agents/prompts.ts:130` · constant · ×1 files · ×2 uses

```ts
export const SCOUT_REPORT_HEAD_COUNT
```

**`SCOUT_REPORT_SECTIONS`** · `src/agents/prompts.ts:127` · constant · ×1 files · ×2 uses

```ts
export const SCOUT_REPORT_SECTIONS
```

The scout report's sections in order, as `PROMPT_SCOUT` asks for them. The first `SCOUT_REPORT_HEAD_COUNT` form its
head (RESULT, ANSWERS): the supervisor's notice carries only the head, the later ones stay in the report file.

**`SUPERVISOR_SCOUT_TIERS`** · `src/agents/scouts.ts:366` · constant · ×1 files · ×1 uses

```ts
export const SUPERVISOR_SCOUT_TIERS
```

The tiers the supervisor may pick for its scouts.

**`SUPERVISOR_TOOLS`** · `src/agents/agent-roles.ts:221-259` · constant · ×1 files · ×1 uses

```ts
export const SUPERVISOR_TOOLS
```

The user's own pi: it loads the plugin directly, without the visibility filter.
The rest is reached by `help {about}` and the CLI; it holds every action the factory calls itself as "supervisor".
The `factory` tool leaves out the repair-marked ones (`offeredActions`); they stay callable.

**`Span`** · `src/agents/wave-flow.ts:12` · type · ×1 files · ×2 uses

```ts
export type Span
```

**`TaskFact`** · `src/agents/metrics.ts:41-47` · interface · ×1 files · ×1 uses

```ts
export interface TaskFact
```

A task's fact: `time` from its first state to done (or to its last state), all states, ms; `pending`: never started.

**`VISIBILITY_TOOL`** · `src/agents/agent-roles.ts:270` · constant · ×1 files · ×4 uses

```ts
export const VISIBILITY_TOOL
```

**`addDoneTasks`** · `src/agents/metrics.ts:122-124` · function · ×1 files · ×1 uses

```ts
export function addDoneTasks(parts: readonly DoneTasks[]): DoneTasks
```

Several waves' done tasks as one.

**`agentMapView`** · `src/agents/context-map.ts:135-155` · function · ×1 files · ×1 uses

```ts
export async function agentMapView(dir: string, role: MapViewRole): Promise<MapAgentView>
```

What a launch of `role` sees of the map at HEAD: the parts every launch holds (`always`: goalMap's index with files,
or taskMap's index of directories and writer instructions) and one part per directory a goal or task may name
(`on-demand`: its view at the role's detail), each rendered exactly as `goalMap` and `taskMap` render it.
- A map that cannot be read answers no parts and a `note` naming the error

**`agentSessions`** · `src/agents/agent-runs.ts:52-54` · function · ×1 files · ×1 uses

```ts
export function agentSessions(records: readonly AgentRecord[], handle: string): AgentSession[]
```

The distinct sessions the records of `handle` name, in order of their first launch.

**`byType`** · `src/agents/metrics.ts:88-96` · function · ×1 files · ×1 uses

```ts
export function byType(runs: readonly Pick<AgentRun, "type" | "usage" | "time">[]): TypeTotals
```

The runs by type, in the order of each type's first run.

**`callerKey`** · `src/agents/agent-runs.ts:23-25` · function · ×1 files · ×1 uses

```ts
export function callerKey(caller: AgentCaller): string
```

The caller's file and directory name: `<kind>-<id URI-encoded>` (`none` for a caller without id).

**`contextPart`** · `src/agents/agent-contexts.ts:18-20` · function · ×1 files · ×1 uses

```ts
export function contextPart(name: string, source: string, stable: boolean, text: string): ContextPartRecord
```

**`directoryOverviewState`** · `src/agents/map-use.ts:26-28` · function · ×1 files · ×1 uses

```ts
export function directoryOverviewState(state: DirectoryState): OverviewState
```

A map view's `DirectoryState` as this log records it.

**`directoryPath`** · `src/agents/scouts.ts:37-40` · function · ×1 files · ×2 uses

```ts
export function directoryPath(path: string): string
```

`path` as repo-map's DirectoryPath: no leading `./`, no trailing `/`; `.` is the root ("").

**`doneTasks`** · `src/agents/metrics.ts:116-119` · function · ×1 files · ×2 uses

```ts
export function doneTasks(tasks: readonly { state: State | "pending"; cost: number | null; time: number | null }[]): DoneTasks
```

The done ones of `tasks`, summed.

**`extensionArgs`** · `src/agents/agent-roles.ts:293-296` · function · ×1 files · ×1 uses

```ts
export function extensionArgs(): string[]
```

The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes.

**`handleRecords`** · `src/agents/agent-runs.ts:65-72` · function · ×1 files · ×1 uses

```ts
export async function handleRecords(handle: string): Promise<AgentRecord[]>
```

Every record of the agent `<type>:<id>`, `id` its own or a unique prefix of it, over every caller's log; none without
a match. A prefix that matches more than one handle is `invalid`.

**`isCommandExitResult`** · `src/agents/session-figures.ts:26-30` · function · ×1 files · ×1 uses

```ts
export function isCommandExitResult(toolName: string, text: string): boolean
```

Whether a failed result is a bash command that ran and exited non-zero: its result, not a failure; 126/127 (not run) are failures.

**`modelCall`** · `src/agents/metrics.ts:23-28` · function · ×1 files · ×2 uses

```ts
export function modelCall(entry: Entry): Entry | null
```

The record of the model call `entry` holds (its `usage`, `provider`, `model`): the message's or the `usage` entry's; null for any other entry.

**`outputBeforeFirstFileChange`** · `src/agents/session-figures.ts:167-177` · function · ×1 files · ×1 uses

```ts
export function outputBeforeFirstFileChange(entries: readonly Entry[]): number
```

The output tokens of the model calls before the first call that changes a file (its own excluded); all of them without one.

**`pageOrNull`** · `src/agents/context-map.ts:49-56` · function · ×1 files · ×1 uses

```ts
export async function pageOrNull(repositoryDir: string, directory: DirectoryPath, options: StoreOptions & { commit: string }): Promise<Page | null>
```

The page of `directory`, null when it is no directory of the tree at the commit.

**`perTask`** · `src/agents/metrics.ts:130-143` · function · ×1 files · ×1 uses

```ts
export function perTask(plans: readonly PlanTasks[], window: Window): PerTask
```

`plans`: newest first.

**`planScouts`** · `src/agents/scouts.ts:338-350` · function · ×1 files · ×1 uses

```ts
export async function planScouts(plan: string): Promise<PlanScout[]>
```

Every scout of `plan` (its store), oldest first.

**`rateLimitError`** · `src/agents/role-child.ts:107-113` · function · ×1 files · ×2 uses

```ts
export function rateLimitError(events: readonly PiEvent[]): string | null
```

The provider's rate-limit error that ended the child's run, null when its run did not end on one.

**`readAgentContexts`** · `src/agents/agent-contexts.ts:45-62` · function · ×1 files · ×1 uses

```ts
export async function readAgentContexts(session: AgentSession): Promise<AgentContext[]>
```

The session's launches in file order; lines before any launch are skipped.

**`readMapReport`** · `src/agents/map-use.ts:93-96` · function · ×1 files · ×1 uses

```ts
export async function readMapReport(store: string): Promise<MapReport | null>
```

The map report last written for `store`; null before any.

**`readMapUse`** · `src/agents/map-use.ts:66-77` · function · ×1 files · ×1 uses

```ts
export async function readMapUse(plan: string): Promise<MapUseEntry[]>
```

The uses of `plan`, oldest first.

**`readScout`** · `src/agents/scouts.ts:231-235` · function · ×1 files · ×1 uses

```ts
export async function readScout(dir: string): Promise<Scout>
```

**`recordScoutState`** · `src/agents/scouts.ts:198-218` · function · ×1 files · ×2 uses

```ts
export async function recordScoutState(dir: string, state: ScoutState, error?: string): Promise<void>
```

Sets the scout's state unless it is final already; a stale read is read again.

**`roleTools`** · `src/agents/agent-roles.ts:262-267` · function · ×1 files · ×1 uses

```ts
export function roleTools(role: ToolRole): RoleTools
```

The tools and `factory` actions a role may use.

**`scoutDir`** · `src/agents/scouts.ts:105-107` · function · ×1 files · ×1 uses

```ts
export function scoutDir(caller: AgentCaller, id: string): string
```

**`scoutDirOf`** · `src/agents/scouts.ts:454-456` · function · ×1 files · ×1 uses

```ts
export async function scoutDirOf(id: string): Promise<string>
```

The folder of the scout whose id is `id` or starts with it.

**`scoutTier`** · `src/agents/scouts.ts:370-375` · function · ×1 files · ×1 uses

```ts
export function scoutTier(caller: AgentCaller["kind"], tier: unknown): Tier | undefined
```

The tier `tier` a scout of a `caller` runs on; undefined: the `scout` role's.

**`scoutsDir`** · `src/agents/scouts.ts:101-103` · function · ×1 files · ×1 uses

```ts
export function scoutsDir(): string
```

**`sendScout`** · `src/agents/scouts.ts:428-451` · function · ×1 files · ×1 uses

```ts
export async function sendScout(request: ScoutRequest, env?: RunnerEnv): Promise<{ dir: string; joined: boolean }>
```

The scout for `request`: the one of its repository's map working on the concern (joined), else a new one. `dir`: the scout's directory.

**`sessionFigures`** · `src/agents/session-figures.ts:75-89` · function · ×1 files · ×1 uses

```ts
export function sessionFigures(entries: readonly Entry[]): SessionFigures
```

The figures of one or several sessions' entries, concatenated.

**`taskUsage`** · `src/agents/metrics.ts:104-106` · function · ×1 files · ×1 uses

```ts
export function taskUsage(runs: readonly Pick<AgentRun, "task" | "usage">[], reviews: readonly { usage: Usage | null }[], taskId: string): Usage | null
```

A task's whole usage: its own run and its scouts' (the runs of its id) and its review records (contract review-records).

**`threadRecordPath`** · `src/agents/tool-server.ts:61-63` · function · ×1 files · ×1 uses

```ts
export function threadRecordPath(session: string): string
```

**`visibleTools`** · `src/agents/agent-roles.ts:283-290` · function · ×1 files · ×1 uses

```ts
export function visibleTools(role: AgentRole, loaded: readonly string[]): string[]
```

The subset of `loaded` that the role's model sees; the configured hidden tools never.

**`waitForScout`** · `src/agents/scouts.ts:385-393` · function · ×1 files · ×1 uses

```ts
export async function waitForScout(dir: string, signal?: AbortSignal): Promise<{ scout: ScoutView; timedOut: boolean }>
```

Waits until the scout in `dir` ended or was interrupted, 15 minutes at the latest.

**`waveFlow`** · `src/agents/wave-flow.ts:30-39` · function · ×1 files · ×1 uses

```ts
export function waveFlow(input: FlowInput): WaveFlow
```

**`waveTime`** · `src/agents/metrics.ts:152-167` · function · ×1 files · ×1 uses

```ts
export function waveTime(wave: WaveSpans, tasks: readonly Partial<Record<State | "gates", number>>[]): WaveTime
```

Where the wave's wall time went. `tasks`: each started task's time by state (`spentUntil`). The wave's
`reviewing` and `merging` time not spent in its gates or reviews is its rebase and landing (`merge`); `queued` counts nowhere.

**`writeMapReport`** · `src/agents/map-use.ts:98-100` · function · ×1 files · ×1 uses

```ts
export async function writeMapReport(store: string, report: MapReport): Promise<void>
```

**`writeScoutDeclaration`** · `src/agents/scouts.ts:170-177` · function · ×1 files · ×1 uses

```ts
export async function writeScoutDeclaration(dir: string, declaration: ScoutDeclaration): Promise<void>
```

**`writtenLog`** · `src/agents/scouts.ts:254-256` · function · ×1 files · ×2 uses

```ts
export function writtenLog(dir: string): Log<typeof written.fields>
```

The log of the scout's map writes, one item per accepted overview or note and per confirmed note path.
