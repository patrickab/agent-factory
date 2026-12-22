# `src/agents`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                       | Description |
| ---------------------------------------------------------- | --- |
| [`agent-contexts.ts`](agents/agent-contexts.ts.md)         | Append-only context records per agent session: launch parts and first-answer cache share. |
| [`agent-roles.ts`](agents/agent-roles.ts.md)               | The one role table ROLES (contexts, tools, extension, plan value) from which every role list derives. |
| [`agent-runs.ts`](agents/agent-runs.ts.md)                 | Agent records (one jsonl line per launch per caller), the one session-file finder and the session-to-threads map. |
| [`context-launcher.ts`](agents/context-launcher.ts.md)     | Renders a role's system prompt and first message from the role table and launcher inputs. |
| [`context-map.ts`](agents/context-map.ts.md)               | Builds the map parts of agents' launch contexts from repo-map, and the per-role view of them that map.agentView answers. |
| [`map-use.ts`](agents/map-use.ts.md)                       | Per-plan log of map deliveries, reads and writes (map-use.jsonl) and the plan's cached map report. |
| [`metrics.ts`](agents/metrics.ts.md)                       | The one home of cost, time and count derivations over agent runs and task facts (contract `metrics`). |
| [`prompts.ts`](agents/prompts.ts.md)                       | The factory's prompt fragments per role (read-only roles' texts read from their role files) and the scout report spec. |
| [`role-child.ts`](agents/role-child.ts.md)                 | Runs every read-only role child in a leased pi-slot, as a t3 thread or on Pi, restoring any edit. |
| [`scout-runner.ts`](agents/scout-runner.ts.md)             | Detached runner of one scout: queue slot, role child in a pi-slot at the snapshot, report.md with MEMORY section. |
| [`scouts.ts`](agents/scouts.ts.md)                         | Scout domain: declaration/state log, detached job, view, cancel, join-by-concern, send with folder snapshot. |
| [`session-figures.ts`](agents/session-figures.ts.md)       | An agent's figures from the entries of its Pi session files (contract `agent-table`), without I/O. |
| [`thread-transcript.ts`](agents/thread-transcript.ts.md)   | A t3 thread's transcript in Pi's shapes, so every reader of Pi messages, entries and usage reads a thread as a Pi… |
| [`tool-server-runner.ts`](agents/tool-server-runner.ts.md) | The machine-wide tool server: `bun tool-server-runner.ts`, started on demand by its client (`tool-server.ts`) with… |
| [`tool-server.ts`](agents/tool-server.ts.md)               | The client of the machine-wide tool server (`tool-server-runner.ts`): two MCP servers under the name `factory`, on… |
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
- [`src/workspace/`](workspace.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`sessionFile`](agents/agent-runs.ts.md#interface-sessionFile) | function | ×9 | ×16 | The session's file `&lt;time>_&lt;id>.jsonl` in its dir, null before it exists. | `src/agents/agent-runs.ts:79-82` |
| [`AGENT_ROLE_ENV`](agents/agent-roles.ts.md#interface-AGENT_ROLE_ENV) | constant | ×7 | ×13 |  | `src/agents/agent-roles.ts:284` |
| [`ScoutView`](agents/scouts.ts.md#interface-ScoutView) | interface | ×7 | ×18 | A scout as clients see it. `running`: its runner lives. `interrupted`: not final, its runner gone. | `src/agents/scouts.ts:86-101` |
| [`compose`](agents/context-launcher.ts.md#interface-compose) | function | ×7 | ×7 | The `role`'s system prompt and first message from `inputs`, and their parts. | `src/agents/context-launcher.ts:139-149` |
| [`sumKnown`](agents/metrics.ts.md#interface-sumKnown) | function | ×7 | ×15 | The sum of the known values; null when none is known. | `src/agents/metrics.ts:62-65` |
| [`AgentRole`](agents/agent-roles.ts.md#interface-AgentRole) | type | ×6 | ×11 |  | `src/agents/agent-roles.ts:215` |
| [`AgentSession`](agents/agent-contexts.ts.md#interface-AgentSession) | type | ×6 | ×10 | An agent's Pi session: its folder and session id. | `src/agents/agent-contexts.ts:32` |
| [`ROLES`](agents/agent-roles.ts.md#interface-ROLES) | constant | ×6 | ×8 |  | `src/agents/agent-roles.ts:102-213` |
| [`agentSessionEntries`](agents/thread-transcript.ts.md#interface-agentSessionEntries) | function | ×6 | ×8 | The session's entries in Pi's shapes: its file's entries merged in time order with its threads' transcripts as message… | `src/agents/thread-transcript.ts:92-103` |
| [`cost`](agents/metrics.ts.md#interface-cost) | function | ×6 | ×16 | The runs' known costs summed; null when none is known. A run of unknown usage is never summed as 0: `unknownRuns` names… | `src/agents/metrics.ts:78-80` |
| [`AgentCaller`](agents/agent-runs.ts.md#interface-AgentCaller) | type | ×5 | ×8 | `id`: the task's, the wave's, the session's, the plan's store or the workspace's (null for a caller without one: the… | `src/agents/agent-runs.ts:22` |
| [`composedPrompt`](agents/role-child.ts.md#interface-composedPrompt) | constant | ×5 | ×5 |  | `src/agents/role-child.ts:222` |
| [`readAgentRecords`](agents/agent-runs.ts.md#interface-readAgentRecords) | function | ×5 | ×7 | The caller's records in file order; none without a log. | `src/agents/agent-runs.ts:41-43` |
| [`recordMapUse`](agents/map-use.ts.md#interface-recordMapUse) | function | ×5 | ×8 | Append `uses` to `plan`'s log, one append per role; nothing without a plan or its store folder. | `src/agents/map-use.ts:54-63` |
| [`withRoleSlot`](agents/role-child.ts.md#interface-withRoleSlot) | function | ×5 | ×5 | Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued. `run` gets the… | `src/agents/role-child.ts:173-187` |
| [`MapReport`](agents/map-use.ts.md#interface-MapReport) | type | ×4 | ×8 | The plan's use of the repository map (contract plans-report). | `src/agents/map-use.ts:80-88` |
| [`ToolRole`](agents/agent-roles.ts.md#interface-ToolRole) | type | ×4 | ×10 | A role that sees tools: an agent role, or the user's own pi. | `src/agents/agent-roles.ts:222` |
| [`agentSessions`](agents/agent-runs.ts.md#interface-agentSessions) | function | ×4 | ×4 | The distinct sessions the records of `handle` name, in order of their first launch. | `src/agents/agent-runs.ts:56-58` |
| [`callUsage`](agents/metrics.ts.md#interface-callUsage) | function | ×4 | ×4 | The usage of the model call `entry` holds, null for any other entry. | `src/agents/metrics.ts:31-33` |
| [`deliveredUses`](agents/context-map.ts.md#interface-deliveredUses) | function | ×4 | ×4 | The `delivered` lines of a launch context's map, for `recordMapUse`. | `src/agents/context-map.ts:44-46` |
| [`runRoleChild`](agents/role-child.ts.md#interface-runRoleChild) | function | ×4 | ×5 | A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early. | `src/agents/role-child.ts:195-204` |
| [`runsUsage`](agents/metrics.ts.md#interface-runsUsage) | function | ×4 | ×5 | The known usages summed; null when none is known. | `src/agents/metrics.ts:73-75` |
| [`unknownRuns`](agents/metrics.ts.md#interface-unknownRuns) | function | ×4 | ×4 | The runs whose usage is unknown, named. | `src/agents/metrics.ts:83-85` |
| [`AGENT_ROLES`](agents/agent-roles.ts.md#interface-AGENT_ROLES) | constant | ×3 | ×6 |  | `src/agents/agent-roles.ts:216` |
| [`AgentRecord`](agents/agent-runs.ts.md#interface-AgentRecord) | type | ×3 | ×4 | `handle`: `&lt;type>:&lt;id>` (`contexts.get`'s handle); `at`: the launch, ISO. | `src/agents/agent-runs.ts:24` |
| [`CHARS_PER_TOKEN`](agents/agent-contexts.ts.md#interface-CHARS_PER_TOKEN) | constant | ×3 | ×3 | Estimated characters per token: the factory's one token estimate, no tokenizer runs. | `src/agents/agent-contexts.ts:13` |
| [`ComposedPrompt`](agents/role-child.ts.md#interface-ComposedPrompt) | type | ×3 | ×5 | A composed message and its volatile parts, to record with the launch. | `src/agents/role-child.ts:220` |
| [`agentSessionIds`](agents/agent-runs.ts.md#interface-agentSessionIds) | function | ×3 | ×4 | The Pi session ids of the distinct sessions of `handle`, oldest first. | `src/agents/agent-runs.ts:61-63` |
| [`cancelScouts`](agents/scouts.ts.md#interface-cancelScouts) | function | ×3 | ×4 | Cancels every scout of `caller` that has not ended (a cancelled task or wave). | `src/agents/scouts.ts:316-318` |
| [`isProbe`](agents/session-figures.ts.md#interface-isProbe) | function | ×3 | ×3 | Whether a failed result only probed: a bash command that exited 1 printing nothing (a grep without a match, `test`), an… | `src/agents/session-figures.ts:41-48` |
| [`rateLimitError`](agents/role-child.ts.md#interface-rateLimitError) | function | ×3 | ×4 | The provider's rate-limit error that ended the child's run, null when its run did not end on one. | `src/agents/role-child.ts:118-124` |
| [`readSupervisorBinding`](agents/tool-server.ts.md#interface-readSupervisorBinding) | function | ×3 | ×4 | The supervisor binding of the engine session; null when it has none. | `src/agents/tool-server.ts:98-100` |
| [`scoutView`](agents/scouts.ts.md#interface-scoutView) | function | ×3 | ×4 | The scout's view; `usage.cost` in dollars, unrounded. | `src/agents/scouts.ts:274-295` |
| [`taskMap`](agents/context-map.ts.md#interface-taskMap) | function | ×3 | ×3 | The map of a task's `paths` (repository-relative files or directories; none = the root): the index of directories and… | `src/agents/context-map.ts:98-102` |
| [`CACHE_RETENTION`](agents/agent-roles.ts.md#interface-CACHE_RETENTION) | constant | ×2 | ×3 | The one cache retention of every agent's pi. | `src/agents/agent-roles.ts:288` |
| [`ContextPartRecord`](agents/agent-contexts.ts.md#interface-ContextPartRecord) | type | ×2 | ×2 | One rendered part of an agent's first context, as the agent got it. | `src/agents/agent-contexts.ts:16` |
| [`Kept`](agents/metrics.ts.md#interface-Kept) | interface | ×2 | ×4 | A final wave's kept record: its runs and task facts, not sums, and its table. `began`: its start event, else its… | `src/agents/metrics.ts:50-56` |
| [`RoleRun`](agents/role-child.ts.md#interface-RoleRun) | interface | ×2 | ×4 | A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).… | `src/agents/role-child.ts:144-151` |
| [`SCOUT_COMMIT_ENV`](agents/scouts.ts.md#interface-SCOUT_COMMIT_ENV) | constant | ×2 | ×2 |  | `src/agents/scouts.ts:51` |
| [`SCOUT_DIR_ENV`](agents/scouts.ts.md#interface-SCOUT_DIR_ENV) | constant | ×2 | ×2 | The scout child's environment: its directory, its map's store and the commit it stamps facts with. | `src/agents/scouts.ts:49` |
| [`SCOUT_ID_ENV`](agents/scouts.ts.md#interface-SCOUT_ID_ENV) | constant | ×2 | ×3 | Set on a scout's runner and child: a scout starts no scout. | `src/agents/scouts.ts:47` |
| [`SCOUT_MAP_STORE_ENV`](agents/scouts.ts.md#interface-SCOUT_MAP_STORE_ENV) | constant | ×2 | ×3 |  | `src/agents/scouts.ts:50` |
| [`factParts`](agents/context-launcher.ts.md#interface-factParts) | function | ×2 | ×2 | Recorded context parts as run-fact parts, each in exactly one kind. | `src/agents/context-launcher.ts:126-128` |
| [`fiveNumbers`](agents/metrics.ts.md#interface-fiveNumbers) | function | ×2 | ×8 | Min, quartiles and max of `values`, quartiles interpolated at (n − 1) × p of the sorted values; null for none. | `src/agents/metrics.ts:174-184` |
| [`goalMap`](agents/context-map.ts.md#interface-goalMap) | function | ×2 | ×2 | The map of a goal: the index with files and the `full` views of the directories the goal names (a path token that is a… | `src/agents/context-map.ts:167-182` |
| [`known`](agents/metrics.ts.md#interface-known) | function | ×2 | ×7 |  | `src/agents/metrics.ts:169-171` |
| [`readThreadRecord`](agents/tool-server.ts.md#interface-readThreadRecord) | function | ×2 | ×2 | The thread record of the engine session; null when it has none. | `src/agents/tool-server.ts:93-95` |
| [`realPath`](agents/scouts.ts.md#interface-realPath) | function | ×2 | ×2 | `path` with its symlinks resolved; as given (absolute) when it does not exist. | `src/agents/scouts.ts:355-361` |
| [`recordAgentLaunch`](agents/agent-runs.ts.md#interface-recordAgentLaunch) | function | ×2 | ×2 | Appends the record with one write, so launches from different processes never tear a line. | `src/agents/agent-runs.ts:35-38` |
| [`recordContext`](agents/agent-contexts.ts.md#interface-recordContext) | function | ×2 | ×3 | Appends `entry` to the session's context record; append only, since launcher and plugin write from different processes. | `src/agents/agent-contexts.ts:39-42` |
| [`roleTools`](agents/agent-roles.ts.md#interface-roleTools) | function | ×2 | ×2 | The tools and `factory` actions a role may use. | `src/agents/agent-roles.ts:277-282` |
| [`scoutDirs`](agents/scouts.ts.md#interface-scoutDirs) | function | ×2 | ×2 |  | `src/agents/scouts.ts:120-127` |
| [`sessionRecords`](agents/agent-runs.ts.md#interface-sessionRecords) | function | ×2 | ×2 | The first record of each distinct session, in order: a rerun or follow-up appends a record of the same session. | `src/agents/agent-runs.ts:46-53` |
| [`sumFigures`](agents/session-figures.ts.md#interface-sumFigures) | function | ×2 | ×2 | Several agents' figures as one, `peakContext` the largest; null for none. | `src/agents/session-figures.ts:180-199` |
| [`taskCost`](agents/metrics.ts.md#interface-taskCost) | function | ×2 | ×2 |  | `src/agents/metrics.ts:108-110` |
| [`taskCount`](agents/metrics.ts.md#interface-taskCount) | function | ×2 | ×3 | Done tasks, and every task but the cancelled ones: the one rule for a look and a kept record alike. | `src/agents/metrics.ts:99-101` |
| [`threadRecordPath`](agents/tool-server.ts.md#interface-threadRecordPath) | function | ×2 | ×2 |  | `src/agents/tool-server.ts:71-73` |
| [`AgentContext`](agents/agent-contexts.ts.md#interface-AgentContext) | type | ×1 | ×3 | One launch of an agent session with its parts; `cacheShare` null until answered or without input tokens. | `src/agents/agent-contexts.ts:29` |
| [`ContextInputs`](agents/context-launcher.ts.md#interface-ContextInputs) | type | ×1 | ×1 |  | `src/agents/context-launcher.ts:58` |
| [`DeliveredOverview`](agents/context-map.ts.md#interface-DeliveredOverview) | type | ×1 | ×1 |  | `src/agents/context-map.ts:37` |
| [`DoneTasks`](agents/metrics.ts.md#interface-DoneTasks) | type | ×1 | ×4 | Done tasks summed: how many, their own cost (dollars) and time (ms); a sum with an unknown member is null. | `src/agents/metrics.ts:113` |
| [`FILE_CHANGE_TOOLS`](agents/session-figures.ts.md#interface-FILE_CHANGE_TOOLS) | constant | ×1 | ×1 | The tools whose call changes a file. | `src/agents/session-figures.ts:19` |
| [`FlowState`](agents/wave-flow.ts.md#interface-FlowState) | type | ×1 | ×3 |  | `src/agents/wave-flow.ts:13` |
| [`FlowTask`](agents/wave-flow.ts.md#interface-FlowTask) | interface | ×1 | ×2 |  | `src/agents/wave-flow.ts:14-19` |
| [`MapContext`](agents/context-map.ts.md#interface-MapContext) | type | ×1 | ×2 | The map parts of a launch context and the overviews they hold. | `src/agents/context-map.ts:39` |
| [`MapUse`](agents/map-use.ts.md#interface-MapUse) | type | ×1 | ×1 |  | `src/agents/map-use.ts:32-35` |
| [`MapUseEntry`](agents/map-use.ts.md#interface-MapUseEntry) | type | ×1 | ×1 |  | `src/agents/map-use.ts:36` |
| [`NoteOutcome`](agents/map-use.ts.md#interface-NoteOutcome) | type | ×1 | ×2 |  | `src/agents/map-use.ts:30` |
| [`PlanScout`](agents/scouts.ts.md#interface-PlanScout) | type | ×1 | ×1 | A scout started for a plan, whoever started it. | `src/agents/scouts.ts:333` |
| [`PlanTasks`](agents/metrics.ts.md#interface-PlanTasks) | type | ×1 | ×1 | A plan as `perTask` reads it: its done tasks, its whole cost (dollars) and its duration (ms). | `src/agents/metrics.ts:127` |
| [`RATE_LIMIT_RETRIES`](agents/role-child.ts.md#interface-RATE_LIMIT_RETRIES) | constant | ×1 | ×2 | Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all. | `src/agents/role-child.ts:60` |
| [`ROLES_DIR`](agents/prompts.ts.md#interface-ROLES_DIR) | constant | ×1 | ×1 | The read-only roles' role files (harness-bridge's role file format) and the files they load as context. | `src/agents/prompts.ts:16` |
| [`RoleLaunch`](agents/role-child.ts.md#interface-RoleLaunch) | interface | ×1 | ×1 | A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change. | `src/agents/role-child.ts:83-115` |
| [`RoleRow`](agents/agent-roles.ts.md#interface-RoleRow) | interface | ×1 | ×3 | - `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as | `src/agents/agent-roles.ts:51-58` |
| [`SCOUT_LENGTHS`](agents/scouts.ts.md#interface-SCOUT_LENGTHS) | constant | ×1 | ×1 | How long a scout's report may be; each has its budget text (`SCOUT_REPORT_BUDGETS`). | `src/agents/scouts.ts:60` |
| [`SCOUT_MEMORY_SECTION`](agents/prompts.ts.md#interface-SCOUT_MEMORY_SECTION) | constant | ×1 | ×1 | The report's last section, appended by the scout runner from its written log, never asked of the model. | `src/agents/prompts.ts:135` |
| [`SCOUT_REPORT_HEAD_COUNT`](agents/prompts.ts.md#interface-SCOUT_REPORT_HEAD_COUNT) | constant | ×1 | ×2 |  | `src/agents/prompts.ts:133` |
| [`SCOUT_REPORT_SECTIONS`](agents/prompts.ts.md#interface-SCOUT_REPORT_SECTIONS) | constant | ×1 | ×2 | The scout report's sections in order, as `PROMPT_SCOUT` asks for them. The first `SCOUT_REPORT_HEAD_COUNT` form its… | `src/agents/prompts.ts:130` |
| [`SUPERVISOR_SCOUT_TIERS`](agents/scouts.ts.md#interface-SUPERVISOR_SCOUT_TIERS) | constant | ×1 | ×1 | The tiers the supervisor may pick for its scouts. | `src/agents/scouts.ts:364` |
| [`SUPERVISOR_TOOLS`](agents/agent-roles.ts.md#interface-SUPERVISOR_TOOLS) | constant | ×1 | ×1 | The user's own pi: it loads the plugin directly, without the visibility filter. The rest is reached by `help {about}`… | `src/agents/agent-roles.ts:229-274` |
| [`Span`](agents/wave-flow.ts.md#interface-Span) | type | ×1 | ×2 |  | `src/agents/wave-flow.ts:12` |
| [`TOOL_SERVER_NAME`](agents/tool-server.ts.md#interface-TOOL_SERVER_NAME) | constant | ×1 | ×1 |  | `src/agents/tool-server.ts:30` |
| [`TaskFact`](agents/metrics.ts.md#interface-TaskFact) | interface | ×1 | ×1 | A task's fact: `time` from its first state to done (or to its last state), all states, ms; `pending`: never started. | `src/agents/metrics.ts:41-47` |
| [`ThreadRecord`](agents/tool-server.ts.md#interface-ThreadRecord) | type | ×1 | ×1 | The assignment file shape of a pi-slot host plus the thread's workspace as given (a symlink is not resolved). | `src/agents/tool-server.ts:54` |
| [`VISIBILITY_TOOL`](agents/agent-roles.ts.md#interface-VISIBILITY_TOOL) | constant | ×1 | ×4 |  | `src/agents/agent-roles.ts:285` |
| [`addDoneTasks`](agents/metrics.ts.md#interface-addDoneTasks) | function | ×1 | ×1 | Several waves' done tasks as one. | `src/agents/metrics.ts:122-124` |
| [`agentMapView`](agents/context-map.ts.md#interface-agentMapView) | function | ×1 | ×1 | What a launch of `role` sees of the map at HEAD: the parts every launch holds (`always`: goalMap's index with files, or… | `src/agents/context-map.ts:135-155` |
| [`bindGrant`](agents/tool-server.ts.md#interface-bindGrant) | function | ×1 | ×1 | Binds the issued grant to the engine session, once; a supervisor grant also writes the session's binding. | `src/agents/tool-server.ts:146-148` |
| [`byType`](agents/metrics.ts.md#interface-byType) | function | ×1 | ×1 | The runs by type, in the order of each type's first run. | `src/agents/metrics.ts:88-96` |
| [`callerKey`](agents/agent-runs.ts.md#interface-callerKey) | function | ×1 | ×1 | The caller's file and directory name: `&lt;kind>-&lt;id URI-encoded>` (`none` for a caller without id). | `src/agents/agent-runs.ts:27-29` |
| [`contextPart`](agents/agent-contexts.ts.md#interface-contextPart) | function | ×1 | ×1 |  | `src/agents/agent-contexts.ts:18-20` |
| [`directoryOverviewState`](agents/map-use.ts.md#interface-directoryOverviewState) | function | ×1 | ×1 | A map view's `DirectoryState` as this log records it. | `src/agents/map-use.ts:26-28` |
| [`directoryPath`](agents/scouts.ts.md#interface-directoryPath) | function | ×1 | ×2 | `path` as repo-map's DirectoryPath: no leading `./`, no trailing `/`; `.` is the root (""). | `src/agents/scouts.ts:39-42` |
| [`doneTasks`](agents/metrics.ts.md#interface-doneTasks) | function | ×1 | ×2 | The done ones of `tasks`, summed. | `src/agents/metrics.ts:116-119` |
| [`extensionArgs`](agents/agent-roles.ts.md#interface-extensionArgs) | function | ×1 | ×1 | The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes. | `src/agents/agent-roles.ts:308-311` |
| [`handleRecords`](agents/agent-runs.ts.md#interface-handleRecords) | function | ×1 | ×1 | Every record of the agent `&lt;type>:&lt;id>`, `id` its own or a unique prefix of it, over every caller's log; none without a… | `src/agents/agent-runs.ts:69-76` |
| [`isCommandExitResult`](agents/session-figures.ts.md#interface-isCommandExitResult) | function | ×1 | ×1 | Whether a failed result is a bash command that ran and exited non-zero: its result, not a failure; 126/127 (not run)… | `src/agents/session-figures.ts:26-30` |
| [`issueGrant`](agents/tool-server.ts.md#interface-issueGrant) | function | ×1 | ×1 | A new, unbound grant: its id for `bindGrant` and the thread's MCP entry; `invalid` for a tool its server lacks. | `src/agents/tool-server.ts:140-143` |
| [`modelCall`](agents/metrics.ts.md#interface-modelCall) | function | ×1 | ×2 | The record of the model call `entry` holds (its `usage`, `provider`, `model`): the message's or the `usage` entry's;… | `src/agents/metrics.ts:23-28` |
| [`outputBeforeFirstFileChange`](agents/session-figures.ts.md#interface-outputBeforeFirstFileChange) | function | ×1 | ×1 | The output tokens of the model calls before the first call that changes a file (its own excluded); all of them without… | `src/agents/session-figures.ts:167-177` |
| [`pageOrNull`](agents/context-map.ts.md#interface-pageOrNull) | function | ×1 | ×1 | The page of `directory`, null when it is no directory of the tree at the commit. | `src/agents/context-map.ts:49-56` |
| [`perTask`](agents/metrics.ts.md#interface-perTask) | function | ×1 | ×1 | `plans`: newest first. | `src/agents/metrics.ts:130-143` |
| [`piEvents`](agents/thread-transcript.ts.md#interface-piEvents) | function | ×1 | ×1 | Pi's events of `messages`: each one's `message_end`, a tool result's `tool_execution_end` before it. | `src/agents/thread-transcript.ts:79-86` |
| [`piMessages`](agents/thread-transcript.ts.md#interface-piMessages) | function | ×1 | ×1 | A turn's transcript items as Pi messages: a user message, one assistant message per text or tool call, one tool result… | `src/agents/thread-transcript.ts:53-76` |
| [`planScouts`](agents/scouts.ts.md#interface-planScouts) | function | ×1 | ×1 | Every scout of `plan` (its store), oldest first. | `src/agents/scouts.ts:336-348` |
| [`rateLimitWaitMs`](agents/role-child.ts.md#interface-rateLimitWaitMs) | constant | ×1 | ×1 | The wait before the rerun after the `retry`-th rate limit (0 first); `FACTORY_RATE_LIMIT_WAIT_MS` sets the first. | `src/agents/role-child.ts:127` |
| [`readAgentContexts`](agents/agent-contexts.ts.md#interface-readAgentContexts) | function | ×1 | ×1 | The session's launches in file order; lines before any launch are skipped. | `src/agents/agent-contexts.ts:45-62` |
| [`readMapReport`](agents/map-use.ts.md#interface-readMapReport) | function | ×1 | ×1 | The map report last written for `store`; null before any. | `src/agents/map-use.ts:93-96` |
| [`readMapUse`](agents/map-use.ts.md#interface-readMapUse) | function | ×1 | ×1 | The uses of `plan`, oldest first. | `src/agents/map-use.ts:66-77` |
| [`readScout`](agents/scouts.ts.md#interface-readScout) | function | ×1 | ×1 |  | `src/agents/scouts.ts:233-237` |
| [`recordScoutState`](agents/scouts.ts.md#interface-recordScoutState) | function | ×1 | ×2 | Sets the scout's state unless it is final already; a stale read is read again. | `src/agents/scouts.ts:200-220` |
| [`recordSessionThread`](agents/agent-runs.ts.md#interface-recordSessionThread) | function | ×1 | ×1 | Appends `thread` to the session's threads unless it is already the last; null drops its entry. | `src/agents/agent-runs.ts:102-107` |
| [`recordingToolServer`](agents/role-child.ts.md#interface-recordingToolServer) | function | ×1 | ×1 | The tool server's `factory` server for one thread start, writing the thread's record as its grant is bound, before the… | `src/agents/role-child.ts:438-463` |
| [`revokeGrant`](agents/tool-server.ts.md#interface-revokeGrant) | function | ×1 | ×1 | Drops an issued, unbound grant; one that is bound or gone is no error (`revokeSession` drops a bound one). | `src/agents/tool-server.ts:151-153` |
| [`revokeSession`](agents/tool-server.ts.md#interface-revokeSession) | function | ×1 | ×1 | Drops every token bound to the session, on both servers, and its supervisor binding. | `src/agents/tool-server.ts:156-158` |
| [`scoutDir`](agents/scouts.ts.md#interface-scoutDir) | function | ×1 | ×1 |  | `src/agents/scouts.ts:107-109` |
| [`scoutDirOf`](agents/scouts.ts.md#interface-scoutDirOf) | function | ×1 | ×1 | The folder of the scout whose id is `id` or starts with it. | `src/agents/scouts.ts:452-454` |
| [`scoutTier`](agents/scouts.ts.md#interface-scoutTier) | function | ×1 | ×1 | The tier `tier` a scout of a `caller` runs on; undefined: the `scout` role's. | `src/agents/scouts.ts:368-373` |
| [`scoutsDir`](agents/scouts.ts.md#interface-scoutsDir) | function | ×1 | ×1 |  | `src/agents/scouts.ts:103-105` |
| [`sendScout`](agents/scouts.ts.md#interface-sendScout) | function | ×1 | ×1 | The scout for `request`: the one of its repository's map working on the concern (joined), else a new one. `dir`: the… | `src/agents/scouts.ts:426-449` |
| [`sessionFigures`](agents/session-figures.ts.md#interface-sessionFigures) | function | ×1 | ×1 | The figures of one or several sessions' entries, concatenated. | `src/agents/session-figures.ts:75-89` |
| [`sessionThread`](agents/agent-runs.ts.md#interface-sessionThread) | function | ×1 | ×1 | The session's last t3 thread, the one a run resumes; null when it has none. | `src/agents/agent-runs.ts:97-99` |
| [`sessionThreads`](agents/agent-runs.ts.md#interface-sessionThreads) | function | ×1 | ×1 | Every t3 thread of the session, oldest first; none when it has none. | `src/agents/agent-runs.ts:92-94` |
| [`supervisorBindingPath`](agents/tool-server.ts.md#interface-supervisorBindingPath) | function | ×1 | ×1 |  | `src/agents/tool-server.ts:79-81` |
| [`supervisorBindingsDir`](agents/tool-server.ts.md#interface-supervisorBindingsDir) | function | ×1 | ×1 |  | `src/agents/tool-server.ts:75-77` |
| [`taskUsage`](agents/metrics.ts.md#interface-taskUsage) | function | ×1 | ×1 | A task's whole usage: its own run and its scouts' (the runs of its id) and its review records (contract review-records). | `src/agents/metrics.ts:104-106` |
| [`threadBriefing`](agents/context-launcher.ts.md#interface-threadBriefing) | function | ×1 | ×1 | The system parts of `parts` that are not role file text, joined: a thread's first-turn briefing; empty when none. | `src/agents/context-launcher.ts:134-136` |
| [`threadPlaces`](agents/role-child.ts.md#interface-threadPlaces) | constant | ×1 | ×1 | The places a new factory thread resolves in: the global place file and the workspace's project place file. The global… | `src/agents/role-child.ts:80` |
| [`transcriptItems`](agents/thread-transcript.ts.md#interface-transcriptItems) | function | ×1 | ×1 | Every item of the thread's transcript, oldest first, over all its pages. | `src/agents/thread-transcript.ts:29-38` |
| [`visibleTools`](agents/agent-roles.ts.md#interface-visibleTools) | function | ×1 | ×1 | The subset of `loaded` that the role's model sees; the configured hidden tools never. | `src/agents/agent-roles.ts:298-305` |
| [`waitForScout`](agents/scouts.ts.md#interface-waitForScout) | function | ×1 | ×1 | Waits until the scout in `dir` ended or was interrupted, 15 minutes at the latest. | `src/agents/scouts.ts:383-391` |
| [`waitUnlessCancelled`](agents/role-child.ts.md#interface-waitUnlessCancelled) | function | ×1 | ×1 | Sleeps `ms`, ending within a second once `cancelled()`; answers whether it slept to the end. | `src/agents/role-child.ts:130-137` |
| [`waveFlow`](agents/wave-flow.ts.md#interface-waveFlow) | function | ×1 | ×1 |  | `src/agents/wave-flow.ts:30-39` |
| [`waveTime`](agents/metrics.ts.md#interface-waveTime) | function | ×1 | ×1 | Where the wave's wall time went. `tasks`: each started task's time by state (`spentUntil`). The wave's `reviewing` and… | `src/agents/metrics.ts:152-167` |
| [`writeMapReport`](agents/map-use.ts.md#interface-writeMapReport) | function | ×1 | ×1 |  | `src/agents/map-use.ts:98-100` |
| [`writeScoutDeclaration`](agents/scouts.ts.md#interface-writeScoutDeclaration) | function | ×1 | ×1 |  | `src/agents/scouts.ts:172-179` |
| [`writtenLog`](agents/scouts.ts.md#interface-writtenLog) | function | ×1 | ×2 | The log of the scout's map writes, one item per accepted overview or note and per confirmed note path. | `src/agents/scouts.ts:256-258` |

**`sessionFile`** · `src/agents/agent-runs.ts:79-82` · function · ×9 files · ×16 uses

```ts
export async function sessionFile(session: AgentSession): Promise<string | null>
```

The session's file `<time>_<id>.jsonl` in its dir, null before it exists.

**`AGENT_ROLE_ENV`** · `src/agents/agent-roles.ts:284` · constant · ×7 files · ×13 uses

```ts
export const AGENT_ROLE_ENV
```

**`ScoutView`** · `src/agents/scouts.ts:86-101` · interface · ×7 files · ×18 uses

```ts
export interface ScoutView extends Omit<ScoutDeclaration, "cwd">
```

A scout as clients see it. `running`: its runner lives. `interrupted`: not final, its runner gone.

**`compose`** · `src/agents/context-launcher.ts:139-149` · function · ×7 files · ×7 uses

```ts
export async function compose(role: ContextRole, inputs: ContextInputs): Promise<{ system: string; first: string; parts: ContextPartRecord[] }>
```

The `role`'s system prompt and first message from `inputs`, and their parts.

**`sumKnown`** · `src/agents/metrics.ts:62-65` · function · ×7 files · ×15 uses

```ts
export function sumKnown(values: readonly (number | null)[]): number | null
```

The sum of the known values; null when none is known.

**`AgentRole`** · `src/agents/agent-roles.ts:215` · type · ×6 files · ×11 uses

```ts
export type AgentRole
```

**`AgentSession`** · `src/agents/agent-contexts.ts:32` · type · ×6 files · ×10 uses

```ts
export type AgentSession
```

An agent's Pi session: its folder and session id.

**`ROLES`** · `src/agents/agent-roles.ts:102-213` · constant · ×6 files · ×8 uses

```ts
export const ROLES
```

**`agentSessionEntries`** · `src/agents/thread-transcript.ts:92-103` · function · ×6 files · ×8 uses

```ts
export async function agentSessionEntries(session: AgentSession): Promise<Entry[]>
```

The session's entries in Pi's shapes: its file's entries merged in time order with its threads' transcripts as
message entries. A file entry keeps its place before a thread message of the same time.

**`cost`** · `src/agents/metrics.ts:78-80` · function · ×6 files · ×16 uses

```ts
export function cost(runs: readonly Pick<AgentRun, "usage">[]): number | null
```

The runs' known costs summed; null when none is known. A run of unknown usage is never summed as 0: `unknownRuns` names it.

**`AgentCaller`** · `src/agents/agent-runs.ts:22` · type · ×5 files · ×8 uses

```ts
export type AgentCaller
```

`id`: the task's, the wave's, the session's, the plan's store or the workspace's (null for a caller without one: the CLI).

**`composedPrompt`** · `src/agents/role-child.ts:222` · constant · ×5 files · ×5 uses

```ts
export const composedPrompt
```

**`readAgentRecords`** · `src/agents/agent-runs.ts:41-43` · function · ×5 files · ×7 uses

```ts
export async function readAgentRecords(caller: AgentCaller): Promise<AgentRecord[]>
```

The caller's records in file order; none without a log.

**`recordMapUse`** · `src/agents/map-use.ts:54-63` · function · ×5 files · ×8 uses

```ts
export async function recordMapUse(plan: string | null, uses: readonly MapUse[]): Promise<void>
```

Append `uses` to `plan`'s log, one append per role; nothing without a plan or its store folder.

**`withRoleSlot`** · `src/agents/role-child.ts:173-187` · function · ×5 files · ×5 uses

```ts
export async function withRoleSlot<T>(request: RoleSlotRequest, run: (slot: PiSlot, folder: string) => Promise<T>): Promise<T | null>
```

Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued.
`run` gets the folder its prompts name and read: the request's session folder, else the slot's.

**`MapReport`** · `src/agents/map-use.ts:80-88` · type · ×4 files · ×8 uses

```ts
export type MapReport
```

The plan's use of the repository map (contract plans-report).

**`ToolRole`** · `src/agents/agent-roles.ts:222` · type · ×4 files · ×10 uses

```ts
export type ToolRole
```

A role that sees tools: an agent role, or the user's own pi.

**`agentSessions`** · `src/agents/agent-runs.ts:56-58` · function · ×4 files · ×4 uses

```ts
export function agentSessions(records: readonly AgentRecord[], handle: string): AgentSession[]
```

The distinct sessions the records of `handle` name, in order of their first launch.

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

**`runRoleChild`** · `src/agents/role-child.ts:195-204` · function · ×4 files · ×5 uses

```ts
export async function runRoleChild(role: ReadOnlyRole, input: RoleLaunch): Promise<RoleRun | null>
```

A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early.
- A run that ends on a rate limit runs again in the same session and slot after a growing wait; after
  `RATE_LIMIT_RETRIES` the last run is answered as it is
- Null: cancelled between runs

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

**`AGENT_ROLES`** · `src/agents/agent-roles.ts:216` · constant · ×3 files · ×6 uses

```ts
export const AGENT_ROLES
```

**`AgentRecord`** · `src/agents/agent-runs.ts:24` · type · ×3 files · ×4 uses

```ts
export type AgentRecord
```

`handle`: `<type>:<id>` (`contexts.get`'s handle); `at`: the launch, ISO.

**`CHARS_PER_TOKEN`** · `src/agents/agent-contexts.ts:13` · constant · ×3 files · ×3 uses

```ts
export const CHARS_PER_TOKEN
```

Estimated characters per token: the factory's one token estimate, no tokenizer runs.

**`ComposedPrompt`** · `src/agents/role-child.ts:220` · type · ×3 files · ×5 uses

```ts
export type ComposedPrompt
```

A composed message and its volatile parts, to record with the launch.

**`agentSessionIds`** · `src/agents/agent-runs.ts:61-63` · function · ×3 files · ×4 uses

```ts
export function agentSessionIds(records: readonly AgentRecord[], handle: string): string[]
```

The Pi session ids of the distinct sessions of `handle`, oldest first.

**`cancelScouts`** · `src/agents/scouts.ts:316-318` · function · ×3 files · ×4 uses

```ts
export async function cancelScouts(caller: AgentCaller): Promise<void>
```

Cancels every scout of `caller` that has not ended (a cancelled task or wave).

**`isProbe`** · `src/agents/session-figures.ts:41-48` · function · ×3 files · ×3 uses

```ts
export function isProbe(toolName: string, text: string): boolean
```

Whether a failed result only probed: a bash command that exited 1 printing nothing (a grep without a match, `test`),
an `ls`/`cat` of a missing path, or a read of a missing file. Its error text must hold the bash exit status line.

**`rateLimitError`** · `src/agents/role-child.ts:118-124` · function · ×3 files · ×4 uses

```ts
export function rateLimitError(events: readonly PiEvent[]): string | null
```

The provider's rate-limit error that ended the child's run, null when its run did not end on one.

**`readSupervisorBinding`** · `src/agents/tool-server.ts:98-100` · function · ×3 files · ×4 uses

```ts
export function readSupervisorBinding(session: string): Promise<SupervisorBinding | null>
```

The supervisor binding of the engine session; null when it has none.

**`scoutView`** · `src/agents/scouts.ts:274-295` · function · ×3 files · ×4 uses

```ts
export async function scoutView(dir: string): Promise<ScoutView>
```

The scout's view; `usage.cost` in dollars, unrounded.

**`taskMap`** · `src/agents/context-map.ts:98-102` · function · ×3 files · ×3 uses

```ts
export async function taskMap(dir: string, paths: readonly string[], commit?: string): Promise<MapContext>
```

The map of a task's `paths` (repository-relative files or directories; none = the root): the index of directories
and the `description` views of the task's directories; and the writer instructions.
- A path's directory: itself when it ends in `/` or is a directory, else its dirname; then its nearest ancestor that
  is a directory of the map, so a folder the task creates counts as its existing parent

**`CACHE_RETENTION`** · `src/agents/agent-roles.ts:288` · constant · ×2 files · ×3 uses

```ts
export const CACHE_RETENTION: "short" | "long"
```

The one cache retention of every agent's pi.

**`ContextPartRecord`** · `src/agents/agent-contexts.ts:16` · type · ×2 files · ×2 uses

```ts
export type ContextPartRecord
```

One rendered part of an agent's first context, as the agent got it.

**`Kept`** · `src/agents/metrics.ts:50-56` · interface · ×2 files · ×4 uses

```ts
export interface Kept
```

A final wave's kept record: its runs and task facts, not sums, and its table. `began`: its start event, else its declaration; `ended`: its final stage.

**`RoleRun`** · `src/agents/role-child.ts:144-151` · interface · ×2 files · ×4 uses

```ts
export interface RoleRun
```

A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).
`isSystemPromptWritten`: the run (or a rate-limited run before it) wrote the system prompt file, so the child got it.
`handoff`: a thread turn's output, valid against its schema; null on Pi and for a turn that ended without one.

**`SCOUT_COMMIT_ENV`** · `src/agents/scouts.ts:51` · constant · ×2 files · ×2 uses

```ts
export const SCOUT_COMMIT_ENV
```

**`SCOUT_DIR_ENV`** · `src/agents/scouts.ts:49` · constant · ×2 files · ×2 uses

```ts
export const SCOUT_DIR_ENV
```

The scout child's environment: its directory, its map's store and the commit it stamps facts with.

**`SCOUT_ID_ENV`** · `src/agents/scouts.ts:47` · constant · ×2 files · ×3 uses

```ts
export const SCOUT_ID_ENV
```

Set on a scout's runner and child: a scout starts no scout.

**`SCOUT_MAP_STORE_ENV`** · `src/agents/scouts.ts:50` · constant · ×2 files · ×3 uses

```ts
export const SCOUT_MAP_STORE_ENV
```

**`factParts`** · `src/agents/context-launcher.ts:126-128` · function · ×2 files · ×2 uses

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

**`readThreadRecord`** · `src/agents/tool-server.ts:93-95` · function · ×2 files · ×2 uses

```ts
export function readThreadRecord(session: string): Promise<ThreadRecord | null>
```

The thread record of the engine session; null when it has none.

**`realPath`** · `src/agents/scouts.ts:355-361` · function · ×2 files · ×2 uses

```ts
export function realPath(path: string): string
```

`path` with its symlinks resolved; as given (absolute) when it does not exist.

**`recordAgentLaunch`** · `src/agents/agent-runs.ts:35-38` · function · ×2 files · ×2 uses

```ts
export async function recordAgentLaunch(record: AgentRecord): Promise<void>
```

Appends the record with one write, so launches from different processes never tear a line.

**`recordContext`** · `src/agents/agent-contexts.ts:39-42` · function · ×2 files · ×3 uses

```ts
export async function recordContext(session: AgentSession, entry: ContextEntry): Promise<void>
```

Appends `entry` to the session's context record; append only, since launcher and plugin write from different processes.

**`roleTools`** · `src/agents/agent-roles.ts:277-282` · function · ×2 files · ×2 uses

```ts
export function roleTools(role: ToolRole): RoleTools
```

The tools and `factory` actions a role may use.

**`scoutDirs`** · `src/agents/scouts.ts:120-127` · function · ×2 files · ×2 uses

```ts
export async function scoutDirs(caller?: AgentCaller): Promise<string[]>
```

**`sessionRecords`** · `src/agents/agent-runs.ts:46-53` · function · ×2 files · ×2 uses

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

**`threadRecordPath`** · `src/agents/tool-server.ts:71-73` · function · ×2 files · ×2 uses

```ts
export function threadRecordPath(session: string): string
```

**`AgentContext`** · `src/agents/agent-contexts.ts:29` · type · ×1 files · ×3 uses

```ts
export type AgentContext
```

One launch of an agent session with its parts; `cacheShare` null until answered or without input tokens.

**`ContextInputs`** · `src/agents/context-launcher.ts:58` · type · ×1 files · ×1 uses

```ts
export type ContextInputs
```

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

**`PlanScout`** · `src/agents/scouts.ts:333` · type · ×1 files · ×1 uses

```ts
export type PlanScout
```

A scout started for a plan, whoever started it.

**`PlanTasks`** · `src/agents/metrics.ts:127` · type · ×1 files · ×1 uses

```ts
export type PlanTasks
```

A plan as `perTask` reads it: its done tasks, its whole cost (dollars) and its duration (ms).

**`RATE_LIMIT_RETRIES`** · `src/agents/role-child.ts:60` · constant · ×1 files · ×2 uses

```ts
export const RATE_LIMIT_RETRIES
```

Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all.

**`ROLES_DIR`** · `src/agents/prompts.ts:16` · constant · ×1 files · ×1 uses

```ts
export const ROLES_DIR
```

The read-only roles' role files (harness-bridge's role file format) and the files they load as context.

**`RoleLaunch`** · `src/agents/role-child.ts:83-115` · interface · ×1 files · ×1 uses

```ts
export interface RoleLaunch
```

A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change.

**`RoleRow`** · `src/agents/agent-roles.ts:51-58` · interface · ×1 files · ×3 uses

```ts
export interface RoleRow
```

- `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as
- `firstMessages`: the first message per context role: the role's own, plus a message kind where it differs
- `extension`: the factory extension module `pi/factory-agent.ts` runs for the role; absent: the role has no factory tool
- `planValue`: the agent value naming the role's plan store; without one, a coder kind's plan is its task's

**`SCOUT_LENGTHS`** · `src/agents/scouts.ts:60` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_LENGTHS
```

How long a scout's report may be; each has its budget text (`SCOUT_REPORT_BUDGETS`).

**`SCOUT_MEMORY_SECTION`** · `src/agents/prompts.ts:135` · constant · ×1 files · ×1 uses

```ts
export const SCOUT_MEMORY_SECTION
```

The report's last section, appended by the scout runner from its written log, never asked of the model.

**`SCOUT_REPORT_HEAD_COUNT`** · `src/agents/prompts.ts:133` · constant · ×1 files · ×2 uses

```ts
export const SCOUT_REPORT_HEAD_COUNT
```

**`SCOUT_REPORT_SECTIONS`** · `src/agents/prompts.ts:130` · constant · ×1 files · ×2 uses

```ts
export const SCOUT_REPORT_SECTIONS
```

The scout report's sections in order, as `PROMPT_SCOUT` asks for them. The first `SCOUT_REPORT_HEAD_COUNT` form its
head (RESULT, ANSWERS): the supervisor's notice carries only the head, the later ones stay in the report file.

**`SUPERVISOR_SCOUT_TIERS`** · `src/agents/scouts.ts:364` · constant · ×1 files · ×1 uses

```ts
export const SUPERVISOR_SCOUT_TIERS
```

The tiers the supervisor may pick for its scouts.

**`SUPERVISOR_TOOLS`** · `src/agents/agent-roles.ts:229-274` · constant · ×1 files · ×1 uses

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

**`TOOL_SERVER_NAME`** · `src/agents/tool-server.ts:30` · constant · ×1 files · ×1 uses

```ts
export const TOOL_SERVER_NAME
```

**`TaskFact`** · `src/agents/metrics.ts:41-47` · interface · ×1 files · ×1 uses

```ts
export interface TaskFact
```

A task's fact: `time` from its first state to done (or to its last state), all states, ms; `pending`: never started.

**`ThreadRecord`** · `src/agents/tool-server.ts:54` · type · ×1 files · ×1 uses

```ts
export type ThreadRecord
```

The assignment file shape of a pi-slot host plus the thread's workspace as given (a symlink is not resolved).

**`VISIBILITY_TOOL`** · `src/agents/agent-roles.ts:285` · constant · ×1 files · ×4 uses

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

**`bindGrant`** · `src/agents/tool-server.ts:146-148` · function · ×1 files · ×1 uses

```ts
export async function bindGrant(grant: string, session: string): Promise<void>
```

Binds the issued grant to the engine session, once; a supervisor grant also writes the session's binding.

**`byType`** · `src/agents/metrics.ts:88-96` · function · ×1 files · ×1 uses

```ts
export function byType(runs: readonly Pick<AgentRun, "type" | "usage" | "time">[]): TypeTotals
```

The runs by type, in the order of each type's first run.

**`callerKey`** · `src/agents/agent-runs.ts:27-29` · function · ×1 files · ×1 uses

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

**`directoryPath`** · `src/agents/scouts.ts:39-42` · function · ×1 files · ×2 uses

```ts
export function directoryPath(path: string): string
```

`path` as repo-map's DirectoryPath: no leading `./`, no trailing `/`; `.` is the root ("").

**`doneTasks`** · `src/agents/metrics.ts:116-119` · function · ×1 files · ×2 uses

```ts
export function doneTasks(tasks: readonly { state: State | "pending"; cost: number | null; time: number | null }[]): DoneTasks
```

The done ones of `tasks`, summed.

**`extensionArgs`** · `src/agents/agent-roles.ts:308-311` · function · ×1 files · ×1 uses

```ts
export function extensionArgs(): string[]
```

The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes.

**`handleRecords`** · `src/agents/agent-runs.ts:69-76` · function · ×1 files · ×1 uses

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

**`issueGrant`** · `src/agents/tool-server.ts:140-143` · function · ×1 files · ×1 uses

```ts
export async function issueGrant(grant: Grant): Promise<{ grant: string; mcpServer: McpServer }>
```

A new, unbound grant: its id for `bindGrant` and the thread's MCP entry; `invalid` for a tool its server lacks.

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

**`piEvents`** · `src/agents/thread-transcript.ts:79-86` · function · ×1 files · ×1 uses

```ts
export function piEvents(messages: readonly PiMessage[]): PiEvent[]
```

Pi's events of `messages`: each one's `message_end`, a tool result's `tool_execution_end` before it.

**`piMessages`** · `src/agents/thread-transcript.ts:53-76` · function · ×1 files · ×1 uses

```ts
export function piMessages(items: readonly TranscriptItem[], result: TurnResult | null, model: string): PiMessage[]
```

A turn's transcript items as Pi messages: a user message, one assistant message per text or tool call, one tool
result per result, and for a failed turn an assistant error at its last item's time. `result`: null for a turn still
running.

**`planScouts`** · `src/agents/scouts.ts:336-348` · function · ×1 files · ×1 uses

```ts
export async function planScouts(plan: string): Promise<PlanScout[]>
```

Every scout of `plan` (its store), oldest first.

**`rateLimitWaitMs`** · `src/agents/role-child.ts:127` · constant · ×1 files · ×1 uses

```ts
export const rateLimitWaitMs
```

The wait before the rerun after the `retry`-th rate limit (0 first); `FACTORY_RATE_LIMIT_WAIT_MS` sets the first.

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

**`readScout`** · `src/agents/scouts.ts:233-237` · function · ×1 files · ×1 uses

```ts
export async function readScout(dir: string): Promise<Scout>
```

**`recordScoutState`** · `src/agents/scouts.ts:200-220` · function · ×1 files · ×2 uses

```ts
export async function recordScoutState(dir: string, state: ScoutState, error?: string): Promise<void>
```

Sets the scout's state unless it is final already; a stale read is read again.

**`recordSessionThread`** · `src/agents/agent-runs.ts:102-107` · function · ×1 files · ×1 uses

```ts
export async function recordSessionThread(session: AgentSession, thread: SessionId | null): Promise<void>
```

Appends `thread` to the session's threads unless it is already the last; null drops its entry.

**`recordingToolServer`** · `src/agents/role-child.ts:438-463` · function · ×1 files · ×1 uses

```ts
export async function recordingToolServer(grant: { role: string; tools: readonly string[] }, record: ThreadRecord): Promise<{ server: ToolServer; revokeUnsettled(): Promise<void> }>
```

The tool server's `factory` server for one thread start, writing the thread's record as its grant is bound, before
the first run. It issues `grant` whatever the places asked of it: the factory's tools are its own.
`revokeUnsettled`: after a failed start, revokes the grant unless it was bound or revoked: the machine-wide tool
server would keep it for the life of its process (runRole revokes its own failures).

**`revokeGrant`** · `src/agents/tool-server.ts:151-153` · function · ×1 files · ×1 uses

```ts
export async function revokeGrant(grant: string): Promise<void>
```

Drops an issued, unbound grant; one that is bound or gone is no error (`revokeSession` drops a bound one).

**`revokeSession`** · `src/agents/tool-server.ts:156-158` · function · ×1 files · ×1 uses

```ts
export async function revokeSession(session: string): Promise<void>
```

Drops every token bound to the session, on both servers, and its supervisor binding.

**`scoutDir`** · `src/agents/scouts.ts:107-109` · function · ×1 files · ×1 uses

```ts
export function scoutDir(caller: AgentCaller, id: string): string
```

**`scoutDirOf`** · `src/agents/scouts.ts:452-454` · function · ×1 files · ×1 uses

```ts
export async function scoutDirOf(id: string): Promise<string>
```

The folder of the scout whose id is `id` or starts with it.

**`scoutTier`** · `src/agents/scouts.ts:368-373` · function · ×1 files · ×1 uses

```ts
export function scoutTier(caller: AgentCaller["kind"], tier: unknown): Tier | undefined
```

The tier `tier` a scout of a `caller` runs on; undefined: the `scout` role's.

**`scoutsDir`** · `src/agents/scouts.ts:103-105` · function · ×1 files · ×1 uses

```ts
export function scoutsDir(): string
```

**`sendScout`** · `src/agents/scouts.ts:426-449` · function · ×1 files · ×1 uses

```ts
export async function sendScout(request: ScoutRequest, env?: RunnerEnv): Promise<{ dir: string; joined: boolean }>
```

The scout for `request`: the one of its repository's map working on the concern (joined), else a new one. `dir`: the scout's directory.

**`sessionFigures`** · `src/agents/session-figures.ts:75-89` · function · ×1 files · ×1 uses

```ts
export function sessionFigures(entries: readonly Entry[]): SessionFigures
```

The figures of one or several sessions' entries, concatenated.

**`sessionThread`** · `src/agents/agent-runs.ts:97-99` · function · ×1 files · ×1 uses

```ts
export async function sessionThread(session: AgentSession): Promise<SessionId | null>
```

The session's last t3 thread, the one a run resumes; null when it has none.

**`sessionThreads`** · `src/agents/agent-runs.ts:92-94` · function · ×1 files · ×1 uses

```ts
export async function sessionThreads(session: AgentSession): Promise<SessionId[]>
```

Every t3 thread of the session, oldest first; none when it has none.

**`supervisorBindingPath`** · `src/agents/tool-server.ts:79-81` · function · ×1 files · ×1 uses

```ts
export function supervisorBindingPath(session: string): string
```

**`supervisorBindingsDir`** · `src/agents/tool-server.ts:75-77` · function · ×1 files · ×1 uses

```ts
export function supervisorBindingsDir(): string
```

**`taskUsage`** · `src/agents/metrics.ts:104-106` · function · ×1 files · ×1 uses

```ts
export function taskUsage(runs: readonly Pick<AgentRun, "task" | "usage">[], reviews: readonly { usage: Usage | null }[], taskId: string): Usage | null
```

A task's whole usage: its own run and its scouts' (the runs of its id) and its review records (contract review-records).

**`threadBriefing`** · `src/agents/context-launcher.ts:134-136` · function · ×1 files · ×1 uses

```ts
export function threadBriefing(parts: readonly ContextPartRecord[]): string
```

The system parts of `parts` that are not role file text, joined: a thread's first-turn briefing; empty when none.

**`threadPlaces`** · `src/agents/role-child.ts:80` · constant · ×1 files · ×1 uses

```ts
export const threadPlaces
```

The places a new factory thread resolves in: the global place file and the workspace's project place file. The
global file is named from `$HOME` at each start, since harness-bridge's default and Bun's `homedir()` keep the home
the process started with: a test's own home then holds.

**`transcriptItems`** · `src/agents/thread-transcript.ts:29-38` · function · ×1 files · ×1 uses

```ts
export async function transcriptItems(engine: Engine, thread: SessionId): Promise<TranscriptItem[]>
```

Every item of the thread's transcript, oldest first, over all its pages.

**`visibleTools`** · `src/agents/agent-roles.ts:298-305` · function · ×1 files · ×1 uses

```ts
export function visibleTools(role: AgentRole, loaded: readonly string[]): string[]
```

The subset of `loaded` that the role's model sees; the configured hidden tools never.

**`waitForScout`** · `src/agents/scouts.ts:383-391` · function · ×1 files · ×1 uses

```ts
export async function waitForScout(dir: string, signal?: AbortSignal): Promise<{ scout: ScoutView; timedOut: boolean }>
```

Waits until the scout in `dir` ended or was interrupted, 15 minutes at the latest.

**`waitUnlessCancelled`** · `src/agents/role-child.ts:130-137` · function · ×1 files · ×1 uses

```ts
export async function waitUnlessCancelled(ms: number, cancelled: () => boolean): Promise<boolean>
```

Sleeps `ms`, ending within a second once `cancelled()`; answers whether it slept to the end.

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

**`writeScoutDeclaration`** · `src/agents/scouts.ts:172-179` · function · ×1 files · ×1 uses

```ts
export async function writeScoutDeclaration(dir: string, declaration: ScoutDeclaration): Promise<void>
```

**`writtenLog`** · `src/agents/scouts.ts:256-258` · function · ×1 files · ×2 uses

```ts
export function writtenLog(dir: string): Log<typeof written.fields>
```

The log of the scout's map writes, one item per accepted overview or note and per confirmed note path.
