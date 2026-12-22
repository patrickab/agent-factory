# Module map

?

## Tree

```text
.
├── .gitignore                          Git ignore list: node_modules/ and .runs/.
├── AGENTS.md                           Rules every change keeps: design, safety, formats, simplicity, decision gates, tests, directory/tier layout.
├── README.md                           Concepts, invariants, lifecycles, workspaces, factory.yaml keys, install, state layout and thread facts.
├── VIEWS.md                            The view contract: agent text, FactoryCard shape, notices, wave table, Pi card/widget/tree/agents-table grid, details.
├── bun.lock                            ?
├── bunfig.toml                         Bun config: preloads src/test-preload.ts before every test file.
├── defaults.yaml                       Default model tiers, per-role tiers and empty agents config; repository settings resolve over it.
├── factory.yaml                        This repo's own factory config: install hooks and gates (types, README size cap, repo-map-selected tests).
├── package.json                        Package manifest: exports core/answers/answer-samples, `factory` bin, scripts, Pi extension entry, pinned deps.
├── roles/                              ?
│   ├── architect.role.md               ?
│   ├── coder.role.md                   ?
│   ├── committer.role.md               ?
│   ├── orchestrator.role.md            ?
│   ├── read-only-shell.md              ?
│   ├── reviewer.role.md                ?
│   └── scout.role.md                   ?
├── scripts/                            ?
│   ├── answer-samples.ts               Regenerates src/answer-samples.ts and src/answer-shapes.json from the view fixtures.
│   ├── backfill-wave-tables.ts         One-time backfill of `Kept.table` (contract agent-table): `bun scripts/backfill-wave-tables.ts`, run once by the…
│   ├── changed-tests.ts                The test gate: runs the test files repo-map says a change can affect (or all), one bun test per file, with flaky rerun.
│   ├── migrate-repo-settings.ts        One-time move of the per-repository settings out of the core store (contract factory-yaml-settings): `bun…
│   ├── tool-sizes.ts                   Prints a markdown report of each role's factory tool sizes (name+description+parameters chars).
│   └── waves-list-sample.ts            Prints one real `waves.list {origin}` answer as JSON over a seeded temp home, for other repos' tests.
├── src/                                ?
│   ├── actions/                        ?
│   │   ├── action.ts                   `action()` and `namespace()` declarations, shared param schemas and helpers, and the action-list text.
│   │   ├── actions-brainstorm.ts       Brainstorm namespace: brainstorm.get, brainstorm.call (as the user), brainstorm.open, and architect-turn notices.
│   │   ├── actions-contexts.ts         contexts.get: the recorded launch contexts and cache share of an agent by handle <type>:<id>.
│   │   ├── actions-contracts.ts        contracts.apply: change one contract fact (a memory-store op) and tell the waves that list it.
│   │   ├── actions-decisions.ts        The decisions namespace: lists a session's decisions and records ones the supervisor took on the owner's behalf.
│   │   ├── actions-gates.ts            gates.prove: run a branch's merge_gates in the background, plus notices of ended/interrupted proofs.
│   │   ├── actions-grants.ts           The grants namespace: the CLI-only steps through which a thread outside the factory's process (a gigachad thread)…
│   │   ├── actions-help.ts             help: one action's full text, or every action one line each.
│   │   ├── actions-insights.ts         The insights namespace: `insights`, the waves' tables aggregated (`stats/insights.ts`, contracts insights-answer and…
│   │   ├── actions-map.ts              The map namespace: `map.agentView`, what an agent of a role sees of a repository's map (`agentMapView`), part by part…
│   │   ├── actions-notices.ts          notices.pending and notices.claim: the notifier's look in the core, claiming what is due to a session.
│   │   ├── actions-plans.ts            plans.finish, plans.get, plans.report, points.close, and the land-hook notice.
│   │   ├── actions-release.ts          The release namespace: `release.status`, the factory's release against its repository's master, and `release.promote`,…
│   │   ├── actions-scouts.ts           scouts.start and scouts.get over the scout domain, plus the supervisor's notice of an ended scout.
│   │   ├── actions-settings.ts         Settings namespace: models.get/set, repos.list/add, branches.list, settings.get/set, config.get/write.
│   │   ├── actions-tasks.ts            tasks.* actions: list, get, timeline, diff, start, retry, cancel, remove, message, wait, update.
│   │   ├── actions-waves.ts            waves.* actions: start, add, get, table, list, retry, cancel, remove, message, update.
│   │   ├── actions-workspaces.ts       The workspaces namespace (contract `workspaces`): an outside agent's long-lived worktree, opened, read, synced, landed,…
│   │   ├── factory-tool.ts             The `factory` Pi tool built from ACTIONS: role-scoped description, merged schema, call and view.
│   │   └── namespaces.ts               The namespace list, the ACTIONS table, ActionName types and callAction (params checked once by schema).
│   ├── agent-call.ts                   CLI entry that runs one factory agent tool for a t3 thread or bound supervisor thread, by engine session id.
│   ├── agents/                         ?
│   │   ├── agent-contexts.ts           Append-only context records per agent session: launch parts and first-answer cache share.
│   │   ├── agent-roles.ts              The one role table ROLES (contexts, tools, extension, plan value) from which every role list derives.
│   │   ├── agent-runs.ts               Agent records (one jsonl line per launch per caller), the one session-file finder and the session-to-threads map.
│   │   ├── context-launcher.ts         Renders a role's system prompt and first message from the role table and launcher inputs.
│   │   ├── context-map.ts              Builds the map parts of agents' launch contexts from repo-map, and the per-role view of them that map.agentView answers.
│   │   ├── map-use.ts                  Per-plan log of map deliveries, reads and writes (map-use.jsonl) and the plan's cached map report.
│   │   ├── metrics.ts                  The one home of cost, time and count derivations over agent runs and task facts (contract `metrics`).
│   │   ├── prompts.ts                  The factory's prompt fragments per role (read-only roles' texts read from their role files) and the scout report spec.
│   │   ├── role-child.ts               Runs every read-only role child in a leased pi-slot, as a t3 thread or on Pi, restoring any edit.
│   │   ├── scout-runner.ts             Detached runner of one scout: queue slot, role child in a pi-slot at the snapshot, report.md with MEMORY section.
│   │   ├── scouts.ts                   Scout domain: declaration/state log, detached job, view, cancel, join-by-concern, send with folder snapshot.
│   │   ├── session-figures.ts          An agent's figures from the entries of its Pi session files (contract `agent-table`), without I/O.
│   │   ├── thread-transcript.ts        A t3 thread's transcript in Pi's shapes, so every reader of Pi messages, entries and usage reads a thread as a Pi…
│   │   ├── tool-server-runner.ts       The machine-wide tool server: `bun tool-server-runner.ts`, started on demand by its client (`tool-server.ts`) with…
│   │   ├── tool-server.ts              The client of the machine-wide tool server (`tool-server-runner.ts`): two MCP servers under the name `factory`, on…
│   │   └── wave-flow.ts                How a wave's time flowed between its tasks and agents (contract agent-table `WaveFlow`), pure over spans in ms since…
│   ├── answer-samples.ts               Generated sample answer of every published action (waves, brainstorm, plans, insights, workspaces).
│   ├── answer-shapes.json              Generated key-path -> type map of each published answer, with its version; detects breaking changes.
│   ├── answers.ts                      Closed set of published answer types and shared enumerations (tiers, roles, states, views); imports nothing.
│   ├── base/                           ?
│   │   ├── card.ts                     The FactoryCard view model (v1) types and the `card()` builder every factory event uses.
│   │   ├── config.ts                   Parses factory.yaml and role prompts as the task's base commit holds them; runs after_create hooks.
│   │   ├── decision-ask.ts             Structured asks to the supervisor (contract decision-ask): the optional params both ask tools add beside `question`…
│   │   ├── dependency-checkouts.ts     Cross-repository dependencies of a plan wave as read-only shared checkouts, linked into every directory where the…
│   │   ├── draft.ts                    Drafts a factory.yaml from the shipped template, filling gates from factory/gates.sh when present.
│   │   ├── engine.ts                   The t3 engine of this process, through `harness-bridge/t3` only: no t3 type reaches the factory.
│   │   ├── factory.template.yaml       The shipped factory.yaml template, commented on hooks, gates, task gates, the review preview and repo settings.
│   │   ├── git.ts                      Thin git facts over the command runner: snapshots, merge-trees, task bases, diffs, worktree state.
│   │   ├── job.ts                      Detached job lifecycle (pid lock, start, read state, stop, run) for proofs, land hooks, scouts, architect.
│   │   ├── lock.ts                     Pid-lock helpers for runners: re-exports memory-store locks, finds a lock's runner, starts and hands off runners.
│   │   ├── models.ts                   The user-level list of allowed provider/model ids (models.yaml) and the `/factory models` command.
│   │   ├── run-facts.ts                The recorded run facts (contract run-facts): their types and enumerations, the one writer (`recordRunFact`,…
│   │   ├── run.ts                      Runs pipeline commands in their own process group with bounded output, timeouts and cancel.
│   │   ├── session-move.ts             Keeps a pi session's cwd stable via a symlink folder repointed at the current pi-slot, rewriting stale paths.
│   │   ├── settings.ts                 Per-repository settings table, committed-settings read, tier/role model resolution, agent config and factory home paths.
│   │   ├── spawn.ts                    Detached spawn of factory runners (optionally in a systemd user scope) with log output, plus stop helpers.
│   │   ├── store-test-kit.ts           Test kit: seeds and reads memory stores synchronously in memory-store's on-disk format.
│   │   ├── store.ts                    The one in-process wrapper over the memory-store library: apply, create, read, facts, ls.
│   │   └── util.ts                     Shared small helpers: FactoryError, error/text/unit formatters, usage sums, byId lookup, path scrubbing.
│   ├── cli.ts                          `factory` CLI: parses args, calls callAction, prints agent text or JSON; also --tool, --call, --view, --tool-spec, slot.
│   ├── core.ts                         The one module clients import: re-exports ACTIONS, callAction, FactoryError and view types.
│   ├── notify/                         ?
│   │   ├── decisions.ts                Reads which notice key a supervisor action answers, and keeps the per-session decisions log.
│   │   ├── notice-look.ts              `notices.pending`: claims what is due to a Pi session and answers with notices, retries, tree and watch info.
│   │   ├── notified.ts                 The exactly-once record of notice sendings (notified.jsonl) with compare-and-append claiming.
│   │   └── notify.ts                   Pure rules for which notices a session is owed: wave, task, reviewer, peer, silence, folded notices and their keys.
│   ├── pi/                             ?
│   │   ├── agent-tools.ts              The agent tool table: every factory tool a t3 thread may get, Pi-free, by name. The tool server…
│   │   ├── agent-values.ts             Agent values a factory agent's tools and hooks read, from the slot host's assignment file.
│   │   ├── brainstorm-session.ts       Brainstorm tool and change digests, scoped to the session's own records, for Pi and thread supervisor sessions.
│   │   ├── cards-tui.ts                Draws FactoryCards in Pi's TUI (notices, brainstorm diffs, factory tool results) with an agent-text switch.
│   │   ├── defaults-command.ts         `/factory-defaults`: shows a repository's tier models and role tiers and where each comes from; changes nothing.
│   │   ├── factory-agent.ts            The extension every factory pi loads first: role tool visibility, every role's extension, run-fact recording.
│   │   ├── feedback-tool.ts            The `feedback` tool: an agent reports what cost runtime or context; stored in the plan's brainstorm.
│   │   ├── git-tool.ts                 The read-only `git` tool of the agent tool table, and `gitRefusal`, the shared read-only git command check.
│   │   ├── index.ts                    The factory's Pi extension entry: picks task or supervisor session kind and routes each Pi event to it.
│   │   ├── map-tools.ts                `map_read` and `map_write` tools over memory-store's repo map, with context from the caller, never the model.
│   │   ├── notifier.ts                 Delivers factory notices into a Pi session: watches files, calls `notices.pending`, sends, feeds the widget.
│   │   ├── read-only-bash.ts           Read-only guard for `bash` in non-writing roles, and the read-only `bash` tool t3 threads get instead of a built-in.
│   │   ├── reviewer-tool.ts            Pi tools of the role children (reviewer, orchestrator, architect) and the Pi-free effects of their turn-ending tools.
│   │   ├── scout-map-write.ts          The scout's factory tools in Pi: map_read, map_write and git from the agent tool table, plus the read-only bash guard.
│   │   ├── scout-tool.ts               The `scout` tool and scout tracker: starts scouts via the CLI child, waits, and holds a coder's turn for reports.
│   │   ├── supervisor-session.ts       The supervisor (task-less) session part of the extension: notifier, waves widget, brainstorm tools, commands.
│   │   ├── task-detail-tui.ts          Scrollable framed TUI window for a task, orchestrator, reviewer or architect detail.
│   │   ├── task-session.ts             A factory task's own Pi session: round pipeline, output limits, worktree guard, target sync, task tools and verbs.
│   │   ├── thread-supervisors.ts       Delivery of factory notices to thread supervisors (contract supervisor-delivery, Notice delivery): one notifier…
│   │   └── tool.ts                     The `factory` tool in Pi and `factoryCall`: every action runs in a CLI child of the checkout on disk.
│   ├── plan/                           ?
│   │   ├── architect-runner.ts         Detached runner entry for the architect job: one turn, then the plan's approval again.
│   │   ├── architect.ts                The plan architect: a read-only child that writes contracts between specifications; job, log and turn runner.
│   │   ├── brainstorm-graph.ts         Pure relation graph of brainstorm records, waves, tasks and agents with status, cost, tokens and timeline.
│   │   ├── brainstorm.ts               A repository's brainstorm: seven memory-store Logs, role schemas, record ownership by session, marks, `from` checks.
│   │   ├── feedback.ts                 Stores and reads agents' feedback as brainstorm `feedback` records tied to a plan store's plan record.
│   │   ├── owner-notes.ts              The plan's owner notes (contract `owner-notes`): `owner-notes.md` in the plan's store, what the owner of the change…
│   │   ├── plan-approval.ts            Starts an approved plan: plan stores, one wave per ready specification, goal updates, stuck notice; guards spec edits.
│   │   ├── plan-landing.ts             `plans.finish`: lands a plan's proven central branch on its target, or declares a fix wave on a stop.
│   │   ├── plan-points.ts              A plan's list of points (minors, handovers, risks, contract changes) kept as brainstorm `point` records.
│   │   ├── plan-stage.ts               The wave runner's plan stage: the plan's approval after each final wave, landing a finished plan, the plan document.
│   │   ├── plan-state.ts               A plan store's own event log and kept fold: declared, landed, landing failed, minors waves declared.
│   │   ├── plan-store.ts               A plan's store: central branch and worktree, specifications, landing order and the sync of a branch with its source.
│   │   ├── plan-views.ts               A plan's own agents (architect turns, plan scouts) as client views, built from job and agent records.
│   │   ├── sync-facts.ts               The facts a target sync is built from (contract target-sync), deterministic and without a model: whether a target…
│   │   └── target-sync.ts              Keeps every branch the factory forked below a repository's target up to date with its source, recursively and without a…
│   ├── pool/                           ?
│   │   ├── pi-slot-host-runner.ts      Process hosting one warm `pi --mode rpc` per pi-slot, serving one assignment at a time over host.sock.
│   │   ├── pi-slot-host.ts             Caller side of a pi-slot host: runs one agent assignment through its socket and records the launch's run facts.
│   │   ├── pi-slots-folder.ts          Prepares, refreshes and removes a pi-slot's git-worktree folder: exactly a checkout, plus venv, node_modules and links.
│   │   ├── pi-slots.ts                 Registry of pi-slot folders: leases, pins, machine-wide cap, LRU eviction and dead-holder work saving.
│   │   ├── pool.ts                     The one slot queue: file-based fair queue with pid-lock holds, used by pi-slots, test/gates slots and the merge queue.
│   │   └── test-slots.ts               Machine-wide test and gates queues (slot pools) shared by every repo, plus `factory slot -- <cmd>`.
│   ├── release.ts                      Release promotion, rollback and status: the current factory code is releases/current, moved only by promote.
│   ├── scenarios/                      ?
│   │   └── scenario-kit.ts             End-to-end scenario kit: real git, runners and pi plugin in a temp dir, with a fake OpenAI-compatible model server.
│   ├── stats/                          ?
│   │   ├── cold-resumes.ts             Detects requests sent after the prompt cache expired and records them per plan in run/cold-resumes.jsonl.
│   │   ├── insights-errors.ts          The `insights` answer's failure sections (contract insights-sections): failed tool calls per tool from the tool-failure…
│   │   ├── insights-roles.ts           The per-role sections of the `insights` answer (contract insights-sections): context cost, tool input share,…
│   │   ├── insights-runtime.ts         The `runtime` section of the `insights` answer (contract insights-sections): each covered wave's wall time split into…
│   │   ├── insights-specs.ts           The `specifications` section of the `insights` answer (contract insights-sections): per specification served by the…
│   │   ├── insights.ts                 The `insights` answer (contract insights-answer): what the waves' tables hold, aggregated per role, per task and per…
│   │   ├── plan-report.ts              A plan's numbers, tool failures, cold resumes, map use and closing summary: `plans.report` and run/report.md.
│   │   └── tool-failures.ts            Records agents' failed tool calls and probes to a jsonl log and reads them back.
│   ├── task/                           ?
│   │   ├── commit-writer.ts            Launches the committer role child that writes a conventional commit message from a diff no factory coder made.
│   │   ├── commitmsg.ts                Pure commit-message rules: conventional title check, the format asked of a model, answer parser and git text.
│   │   ├── core-test-kit.ts            Shared test fixture: scratch dir, scripted fake `pi` (json and pi-slot rpc modes), real git repos and wave/plan helpers.
│   │   ├── gates.ts                    The one gate runner: runs gate commands in order on a tree with slot queueing, one rerun and flaky detection.
│   │   ├── land-hook.ts                Pushes landed targets and plan branches to their upstream; runs the detached `hooks.after_land` job once per landing.
│   │   ├── launch.ts                   Starts a task (branch, record, detached runner) and delivers messages to its session; removes tasks through git only.
│   │   ├── map-gaps.ts                 Map gaps a change leaves: headerless code files, overviews made stale and stale file notes, via repo-map at a commit.
│   │   ├── merge.ts                    The merge step of a task or wave: commit, bring the target in, merge gates, guarded move of the target branch.
│   │   ├── move-target.sh              Shell program that moves a target branch to a task's commit under the merge lock (fast-forward or compare-and-swap).
│   │   ├── ops.ts                      Operations of a factory task (verbs, round end, settle, merge, resume) over OpsDeps, for Pi and thread coders.
│   │   ├── output-limits.ts            Counts a coder's output tokens per round/report span over its session entries and decides when to tell or stop it.
│   │   ├── pipeline.ts                 Control flow of one task round over injected steps: gates, protected paths, tests, map gaps, then reviewing or merging.
│   │   ├── review-browser.ts           The reviewer's browser on the running preview: the values a review with a ready preview gets, the one agent-browser…
│   │   ├── reviewer.ts                 The reviewer child: shows the diff via read_diff, reads its verdict (Pi tool call or thread handoff) into a ReviewerRun.
│   │   ├── runner.ts                   Detached per-message process that runs a task's agent (Pi or t3 thread) in a pi-slot until the task rests.
│   │   ├── session-inbox.ts            Reads of a task's Pi session file (factory entries) and its inbox of follow-up messages.
│   │   ├── state.ts                    Pure task state: session entry shapes, the reducer that rebuilds a task Snapshot, round budget and coder feedback texts.
│   │   ├── task-shape.ts               Shape of a wave task's body (one text or change/contracts/tests): types, validator, test-file reader and markdown.
│   │   ├── task-steps.ts               Task steps that need nothing of its wave: its diff, a command to a resting task, and what removing it would drop.
│   │   ├── task-views.ts               The task as clients see it (TaskView), read from its session, with timeline, scouts and per-action refusals.
│   │   ├── tasks.ts                    The factory's list of tasks outside any Pi session: one JSON record per task and the task lock.
│   │   ├── thread-task.ts              A task's coder or documenter as a t3 thread (contract thread-coders): the task flow the factory Pi extension runs for a…
│   │   ├── tool-outbox.ts              A thread coder's tool outbox: what its tools (`pi/agent-tools.ts`, in the tool server's process) hand to the task…
│   │   └── worktree-sync.ts            Brings a running coder's worktree up to a commit of its mainBranch (contract target-sync, task side). A merge, never a…
│   ├── test-preload.ts                 Test preload: fake systemd-run on PATH, private agent dir and memory-store root, 30 s timeout, no role env.
│   ├── views/                          ?
│   │   ├── agent-view.ts               What holds for every text an agent reads: `scrub` (no paths/homes/full uuids) and one-line errors with the way out.
│   │   ├── brainstorm-answer.ts        Builds the brainstorm answer (`brainstorm.get`): logs plus a relation graph over plans, waves, tasks and agents.
│   │   ├── cards.ts                    The card of each factory event (task, wave, insights, scout, proof, release, workspace, decision) and its agent text
│   │   ├── plan-answer.ts              The `plans.get` answer and what plan views and the report share: stage text, served specifications, specification costs.
│   │   ├── plan-card.ts                The plan's lean landing card for the supervisor: commit, cost, time, counts, new owner notes and where the details are.
│   │   ├── session-widget.ts           Pure drawing and click model of the session widget: the factory tree and agents table on one grid, windowed by height.
│   │   ├── task-detail.ts              Markdown detail views of a task, a wave's orchestrator and reviewer and a plan's architect.
│   │   ├── tree-input.ts               The one assembly of the factory tree's input over wave looks (`waves.list`, Pi widget), plus the notifier's inputs.
│   │   ├── view-fixtures.ts            Deterministic fixture views for view tests, plus the published answer samples and answer-shape regeneration.
│   │   ├── view-rows.ts                The factory tree and agents table view model (contract factory-tree) every surface renders; pure.
│   │   └── wave-answers.ts             The answers of `waves.get` (waveDetail) and `waves.list` (listWaveAnswer).
│   ├── wave/                           ?
│   │   ├── contracts.ts                Wave contracts: memory-store facts tasks work by, their stamps, change diffs, apply and change reporting to waves.
│   │   ├── gates-prove.ts              Gate proof: merge_gates run on a branch tip in a detached job so a target is known green before a wave declares on it.
│   │   ├── orchestrator-session.ts     Reads a wave's orchestrator session for looks: turns, calls, usage, running turn subject, answered coder questions.
│   │   ├── orchestrator.ts             A wave's orchestrator: one resumed session per wave (Pi or t3 thread) for orchestrating, questions, rulings, relays.
│   │   ├── release-promotion.ts        The factory's release against its repository's master (`release.status`) and a promotion started by an action…
│   │   ├── review-each.ts              A wave's per-task review queue and fit pass: a resumed Pi session or a fresh thread per review; hands verdicts over.
│   │   ├── review-preview.ts           The running preview around one task review (contracts review-preview, review-ui-checks): when the task's change touches…
│   │   ├── role-figures.ts             The role figures of a wave's table (contract agent-table) that come from the wave's records and git, one function per…
│   │   ├── scout-caller.ts             Resolves who started a scout (wave, plan, task or session) from the pi-slot folder it runs in.
│   │   ├── wave-build.ts               Wave runner stages orchestrating and building: orchestrator turns, task starts, relays, questions, rulings.
│   │   ├── wave-cancel.ts              waves.cancel and the clean-up after a cancelled wave: scouts, tasks, conflict-branch undo, orphaned branch detach.
│   │   ├── wave-declare.ts             waves.start and waves.add: declare a wave in full or not at all, and add/replace its tasks.
│   │   ├── wave-fixes.ts               Fix tasks the factory adds itself: a wave's conflict tasks (with markers commit) and the reviewer's `fix:` tasks.
│   │   ├── wave-kept.ts                Builds and records the kept record of a final wave (runs, task facts and its table) as a `kept` event.
│   │   ├── wave-message.ts             waves.message: a supervisor message to a wave's orchestrator, one `message` event, poking a live wave.
│   │   ├── wave-process.ts             Process-wide state of the wave runner's steps: stop flag, command runner, stage-change append, held review slot.
│   │   ├── wave-proof-gate.ts          A wave's proof gate: tasks start only after its base's gate proof passed; waves.retry proves the tip again.
│   │   ├── wave-queue.ts               Queue of waves waiting on others (`after`): resolving names, the wait/stack look, starting a queued wave, pokes.
│   │   ├── wave-record.ts              Wave record: event union, WaveFold, the pure fold (`applyWaveEvent`), stage table and readers of events.
│   │   ├── wave-remove.ts              waves.remove: deletes a wave's record, its tasks and, when nothing can be lost, its branch.
│   │   ├── wave-retry.ts               Retries a blocked or interrupted wave (waves.retry), and retries a gates-blocked wave by itself on a green target tip.
│   │   ├── wave-review.ts              Wave runner stages reviewing and merging: rebase, suite gates, fit pass, conflicts, the one-commit landing.
│   │   ├── wave-runner.ts              Detached process driving one wave to rest: lock, poke loop, stage dispatch; the runner's composition root.
│   │   ├── wave-store.ts               A wave's log, kept fold, per-repo index, markers, lock and poke; the one place waves are read and appended.
│   │   ├── wave-table.ts               A wave's table (contract agent-table): one row per agent of its look with its session figures, wall time, cost and its…
│   │   ├── wave-task-start.ts          The wave runner's scheduler: launches every startable pending task and records its `task` event.
│   │   ├── wave-task-steps.ts          Checked steps of a task that touch its wave: lookup, lock, start, retry, cancel, remove, message.
│   │   ├── wave-tasks.ts               Pure task scheduling of a wave (what may start, is stranded, unreachable or stuck) and task-spec validation.
│   │   ├── wave-test-kit.ts            Shared test kit of wave tests: real git repos, waves with task records and sessions, fake pi, session writers.
│   │   ├── wave-update.ts              tasks.update, waves.update, a coder's handover and the runner's `launchSpec` claim.
│   │   ├── wave-views.ts               The wave as clients see it: lookWave, task views, agent rows, rest/attention checks and allowed actions.
│   │   └── wave-wait.ts                tasks.wait: polls watched tasks, waves, proofs and workspaces until all rest, one needs attention, or time runs out.
│   └── workspace/                      ?
│       ├── workspace-land-runner.ts    `bun workspace-land-runner.ts <workspace id>`: the detached runner of one workspace's land job (`landJob`). `startLand`…
│       ├── workspace-land.ts           Lands a workspace's work on its target as a detached job through the factory's one merge, at most once.
│       ├── workspace-review-runner.ts  `bun workspace-review-runner.ts <workspace id>`: the detached runner of one workspace review (`workspace-review.ts`…
│       ├── workspace-review.ts         `workspaces.review`: the factory reviewer judges a workspace's diff against its base, as a detached job (contract…
│       ├── workspace-sync.ts           `workspaces.sync`: brings the target's green tip into a workspace's worktree at its agent's turn boundary (contract…
│       └── workspaces.ts               Workspaces (contract `workspaces`): the record of an outside agent's long-lived worktree, its store and its open and…
└── tsconfig.json                       Strict noEmit TypeScript config over src/ and scripts/, Bun types, .ts imports allowed.
```

## Entry points

- [`src/agent-call.ts`](map/src/agent-call.ts.md) — Per-tool-call child of the t3 tool server

## Pages

- [`.gitignore`](map/.gitignore.md)
- [`AGENTS.md`](map/AGENTS.md.md)
- [`README.md`](map/README.md.md)
- [`VIEWS.md`](map/VIEWS.md.md)
- [`bun.lock`](map/bun.lock.md)
- [`bunfig.toml`](map/bunfig.toml.md)
- [`defaults.yaml`](map/defaults.yaml.md)
- [`factory.yaml`](map/factory.yaml.md)
- [`package.json`](map/package.json.md)
- [`roles/`](map/roles.md)
- [`scripts/`](map/scripts.md)
- [`src/`](map/src.md)
- [`tsconfig.json`](map/tsconfig.json.md)
