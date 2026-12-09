# Decisions

Generated from the decision log of the plan's brainstorm when a plan lands; edit the decisions in the brainstorm, not here.

## Stores live in ~/.pi/memory_store, one per repository (decision-1)

Per machine, not committed; only rendered views go into the repository.

From: question-1, idea-1

## Rendered on every merge to main by the factory and by /repomix (decision-2)

The factory renders the committable view at each merge to main; /repomix renders too and injects the module map programmatically (not agent output). The /repomix agent reads the repomix output and cross-checks the map for concise, relevant, current content.

From: question-2, idea-1

## repo-map is its own small repository, a plugin of memory-store built on its log primitive (decision-3)

Little code: tree, descriptions, facts, staleness, render.

From: question-4, idea-1

## architecture.md stays a pure /repomix output, not part of the repo-map (decision-4)



From: question-6, idea-1

## Today's stores move with a one-time migration script (decision-5)

Run by the supervisor at deploy, then deleted.

From: question-7, idea-1

## Agents stop reading .docs/; the memory store is the source of truth (decision-6)

Whatever agents write in the repo-map may also be rendered to .docs/<name>.md for humans.

From: idea-1

## Stale module-map parts are refreshed by /repomix and by scouts (decision-7)

repo-map computes the stale entries; /repomix refreshes all of them; between runs scouts get the stale lines of their area to update.

From: question-5, idea-1

## memory-store becomes a TypeScript (Bun) package that absorbs the record/log primitive, schemas and renderers (decision-8)

The factory's records.ts, field schemas and jsonl-to-markdown rendering move into memory-store; the factory and repo-map call it as a library. Plugins (repo-map, factory logs) declare their schemas and renderers there.

From: question-8, question-3, idea-1

## The repo-map's subjects are free, with three fixed rules (decision-9)

One subject per file; every claim cites file:line; every file has a one-line subject for the index. The module map is the only fixed part.

From: question-9, idea-1

## The planner names every reading list; map files are ordered oldest change first (decision-10)

Every path except the fast lane goes through the planner; the architect does not always run. Planner names an orchestrator's map files, the orchestrator a coder's. In every context, map files are ordered by last change, oldest first, so the cached prefix survives.

From: question-10, idea-1

## Module map: stored as one log entry per path, rendered as an indented tree with one line per entry (decision-11)

Stored: {path, line, stamp} per described path in a jsonl log (agent-friendly: one entry is one write, diffable, stale per entry). The tree is computed from git ls-files at render. Rendered to the same markdown for agents and humans: indented list, folders with trailing '/', '— description' after each name, no box-drawing characters (they cost tokens), ★ for entry points, generated/vendored folders and test folders collapsed to one line. Undescribed paths render with '— ?' so the gap is visible.

From: idea-1

## New repositories ~/git/memory-store and ~/git/repo-map (TypeScript, Bun), registered with the factory (decision-12)



From: question-11, idea-1

## memory-store drops its MCP server: CLI plus library (decision-13)

Pi tools come from the plugins.

From: question-12, idea-1

## The module map describes every path that is not gitignored (decision-14)

Every folder and every file from git ls-files, no collapsing; this replaces the collapsing in decision-11.

From: question-13, idea-1

## The module map takes an optional exclude list beside .gitignore (decision-15)

Three layers: .git/ is always excluded (hardcoded); .gitignore is respected; an optional .repomapignore in the repository root (gitignore syntax, e.g. assets/**, *.lock) leaves out further tracked paths. Excluded paths are neither described nor reported stale. Without .repomapignore: every tracked path. Extends decision-14.

From: idea-1

## Entities relate to each other generically; the view renders the roots as cards with their related entities layered inside (decision-16)

Any record (idea, question, decision, plan, specification) and factory entity (plan, wave, task) may name the entities it comes from; that is the only link kind. Roots are entities nothing points above: usually ideas, but any entity can be a root and there can be many. No fixed hierarchy is handcrafted; a question raised by a decision is simply a question that names that decision.

From: question-14, idea-2, idea-5

## Factory work starts from the brainstorm: the supervisor writes plan and specifications, the owner approves, brainstorm.flush writes the plan file (decision-17)

brainstorm.flush already writes the plan file (plans.write) from the approved specifications. The supervisor never calls plans.write directly for brainstorm work. Each goal written by flush carries the ideas of its specification, so the tree shows the plan's waves and tasks under those ideas. A plan spanning several repositories is one brainstorm plan flushed per repository.

From: question-15, idea-2

## Every agent's context is traceable and visualized (decision-18)

Per agent: its exact first context (system prompt, first message, the files they name) shown as its parts in order with their size in tokens and which part was cached, so inefficiencies stand out; per repository the rendered .docs/. Opened from the tree and the agents table.

From: question-16, idea-2

## The tree replaces the grouped lists (decision-19)

Cards layered by relation, roots at the top; open questions marked, with a filter 'open only'. The exact rendering stays open and is easy to change.

From: question-17, idea-2, idea-5

## One action table in the factory code is the single source of action texts (decision-20)

The schema, a help action and the README reference are generated from it; whatever is easiest to keep in sync.

From: question-18, idea-3

## Each role gets exactly the tools and actions it needs, declared in one place (decision-21)

Agents' own tools get the same slimming. Per role one declaration of its tools and factory actions, next to the role's context declaration in src/context-launcher.ts.

From: question-19, idea-3

## Every failed tool call is logged deterministically and shown in plans.report (decision-22)

Per call: role, agent, tool, action, error. The retro reads them; no separate before/after study.

From: question-20, idea-3

## The fast lane merges through the merge queue with gates (decision-23)

Parallel fast-lane tasks build freely; at the end each rebases on the current target and runs the repository's gates on exactly that tree before the target fast-forwards; red goes back to its coder. No review, no orchestrator. Optional hint when a running fast-lane task touches the same files.

From: idea-8

## The planner is dropped (decision-24)

The brainstorm turns the owner's ideas into precise, ordered specifications; that was the planner's job. Flush declares the waves directly.

From: idea-8

## One wave per goal, led by one lead (decision-25)

One specification is one goal is one wave; its lead (today's orchestrator) reads, designs, writes the contracts it provides and the tasks, and rules on failures. Order between goals is stated in the specification (builds on).

From: idea-8

## No size limit on goals (decision-26)

The owner judges a goal's size; a lead that finds its goal too big asks the supervisor.

From: idea-8

## The architect stays, started by the supervisor for big changes (decision-27)

For large changes where long-term, integrable interfaces matter: before the goals start, the architect reads the code and the goals and writes the contracts between them. The supervisor asks for it on the plan; it never runs by default.

From: idea-8

## The map is not rendered into the repository (decision-28)

No .docs/map and no render on merge; nobody reads it back and it costs a suite run per landing. Replaces decision-2 for the map.

From: idea-8

## The architect is requested by a clickable circle at the top right of a plan card (decision-29)

Set by the supervisor or the owner before approval; with it set, approval starts the architect first and the leads once its contracts exist.

From: idea-8

## Pending plan-file versions go; a store per repository under ~/.pi/memory_store/<repo> stays (decision-30)

Reverses the ruling of 2026-12-01: the brainstorm's approval is the one hold. Everything else of the plan-file buffer is removed.

From: idea-8

## The review's removal list is accepted as a block (decision-31)

Coordination between small waves (mergeOnly, recut, held, order_wave, file exclusion), unused stages and waves.approve, placeholders, .state.json, the README action reference, memory-store's plugin seam with render/stale, acceptance tests removed after the gates, render on merge, module_map_write and the description log, rewriteStaleMap, maxMapChars and the whole-map form, legacy readers and leftovers.

From: idea-8

## Approval starts the plan (decision-32)

Approving a brainstorm plan flushes it and starts its waves (one per specification) in the repository each specification names; no separate flush or plans.start. Open points, decisions taken on the owner's behalf and feedback come back as records linked to the plan.

From: idea-8

## The brainstorm links by one relation, from (decision-33)

idea, ideas and closes_questions go; a question names its idea in from, a decision names the questions it answers in from.

From: idea-8

## Role prompts lose their scaffolding (decision-34)

The about 120 rule lines in the orchestrator, coder and reviewer prompts and the five-field test kinds shrink to what a strong model needs; each rule kept only if a measured failure still needs it.

From: idea-8

## The supervisor's factory tool offers only the protocol's actions (decision-35)

Repair and setup actions stay reachable through help and the CLI.

From: idea-8

## Review trimmed (decision-36)

The fit pass only for waves with two or more tasks; a 'file missing or unchanged' finding is checked against the diff's paths before a round is charged; minor findings fixed once per plan.

From: idea-8

## A red suite is rerun on the base before a ruling (decision-37)

Failures that exist on the base are reported, not charged to the wave.

From: idea-8

## The lead starts during the gate proof; a failed proof is repaired by waves.retry (decision-38)

No cancel and new tag.

From: idea-8

## Contracts stay as they are: memories (decision-39)

Contract facts stay memories in the plan store. Turning them into documents gains little (two tool error classes) and would lose memories' facilities should contracts ever need staleness.

From: idea-8

## Agent sessions run under a stable path, so a resumed session keeps its prompt cache (decision-40)

Each wave's and task's sessions start in a fixed path (a symlink to whatever slot is free); nothing in a system prompt depends on a slot path. Measured by the cold-resume log before and after. After lean.

From: idea-8

## Notices are one line per event, details on request (decision-41)

A merged wave: tag, state, cost, open points of the wave and plan, needs-you if any. Commit lists, task lists, histories and the plan's whole wave list only through waves.get / plans.report. Lead questions, blocks and failures stay complete.

From: idea-10

## A notice is delivered once; a reminder only when its state changed (decision-42)

No 'still open after 10 min' repeats of an unchanged state, no re-delivery after a restart.

From: idea-10

## The brainstorm diff carries the owner's and agents' edits verbatim, factory records as a count (decision-43)

Points, feedback and decisions the factory writes appear per plan as one line: 'plan X: N points (M open), K feedback, J decisions'; the supervisor reads them with brainstorm.get when needed. Records written by the owner or the supervisor stay verbatim.

From: idea-10

## Contract facts show their ids and the schema says what an op needs (decision-44)

contract_write add returns the new fact's id; update or retire of a path holding one fact needs no id; a new fact path without description gets a default; the brief prints each contract fact's id.

From: idea-10

## Factory briefs and full-file reads are never compacted (decision-45)

The brief and files an agent reads whole come back whole; long ones are paged with offset, never silently cut.

From: idea-10

## read_diff says when it is cut and lists every changed path (decision-46)

A truncated diff names the paths and line counts it left out.

From: idea-10

## Exempt reads from RTK compaction by mutating rangeless `read` calls to offset 1 in factory-agent.ts's tool_call handler (decision-47)

pi-rtk-optimizer has no path exemption and its only config lives in the user's global agent dir (missing key = enabled); an explicit range is its one exemption. Pi's own read then pages explicitly at 2000 lines/50KB. This covers briefs and every whole-file read with ~5 lines, without touching user config or prompts.

Wave quiet/specification-13

From: plan-12

## Fact ids appear only in the orchestrator and architect briefs (readContract withIds flag); stamps, change notes, coder prefixes stay id-free (decision-48)

Only those roles write contracts; ids in diffed or stamped texts would turn every id into a spurious change.

Wave quiet/specification-13

From: plan-12

## update/retire without id infer the id only when the path holds exactly one fact; several facts are refused with their ids listed (decision-49)

Guessing among several facts would silently change the wrong one.

Wave quiet/specification-13

From: plan-12

## Default description only when the fact path has no fact yet (decision-50)

memory-store overwrites an existing memory's description whenever one is passed.

Wave quiet/specification-13

From: plan-12

## read_diff keeps cutting at PATCH_MAX_CHARS but its marker names the file the cut falls in (left-out lines) and every later file with its line count, uncapped (decision-51)

The requirement asks every left-out path with its line count; the header list's PATHS_MAX cap must not hide any of them.

Wave quiet/specification-13

From: plan-12

## No docs task (decision-52)

No README/VIEWS concept changes; tool descriptions are updated in the tasks themselves.

Wave quiet/specification-13

From: plan-12

## The supervisor is woken only when a plan is done, something went wrong, or an agent addresses it (decision-53)

Everything else is readable on demand and may arrive without waking, one line each. A wake for a failure or a question carries the full current state; a finished plan arrives as one summary (built features per goal, decisions taken on the owner's behalf, frictions, open points, cost, time) from which the supervisor writes the final report to the owner.

From: idea-10

## Only the notice's agent text becomes one line (`lineNotice`, `cardLine` in src/cards.ts); the card that people see in Pi's TUI and gigachad-bot keeps its rows (commits, milestone waves, plan landing) (decision-54)

The goal is the supervisor's context. People read cards, not the agent text (AGENTS.md: two readers, two forms), so their view keeps its detail.

Wave quiet/specification-12

From: plan-12

## Each notice builder chooses one-line or complete explicitly. One-line: merged or cancelled wave, contract changed, reviewer fix tasks started, gates passed or flaky, after_land exit 0, architect done. Complete: every question, block, failure, silence, interrupted or unreachable notice, reviewer and orchestrator notes, the untold-message notice and scout reports (decision-55)

Tone alone does not separate them: scout reports and reviewer notes are quiet cards, but their text is what the supervisor needs whole. The requirement keeps lead questions, blocks and failures complete.

Wave quiet/specification-12

From: plan-12

## The one line is cardText's head (title, id, state, progress, tag, cost), plus the `open points` and `plan` rows, plus `next`. It carries no separate 'needs you' marker (decision-56)

Only informational notices are one-line, and they never need an answer (waveNeedsAttention is false for merged/cancelled). A notice that needs the supervisor is complete and starts a turn, so the complete form is the needs-you signal.

Wave quiet/specification-12

From: plan-12

## No reminders at all: a notice key is sent once, and the first-look resend after a restart is removed; notified.ts keeps only the set of delivered keys (decision-57)

Every key already names the state it reports (task round/at, wave stage-event index, silentSince), so a changed state is a new key, delivered once. Timed reminders only repeated unchanged states. This removes code instead of adding a state fingerprint.

Wave quiet/specification-12

From: plan-12

## Brainstorm diff: `by` user or supervisor is shown verbatim; every other `by` is the factory's and is counted as distinct items per record per plan record (found via the item's `from`, or the plan record itself). The unlinked-decisions list leaves out decisions not written by user or supervisor (decision-58)

The factory writes points (factory), feedback (agent roles), decisions (orchestrator) and the plan's factory_plans edit (factory) under varying `by` values. The people's two role names are the stable side to test against. Listing every orchestrator decision on each new idea would bring back the noise the goal removes.

Wave quiet/specification-12

From: plan-12

## No contract for this wave (decision-59)

The three tasks share no interface or file. The docs task waits for all three and reads the code as built.

Wave quiet/specification-12

From: plan-12

## The plan summary is computed by the wave runner when the plan lands and stored as the text of the existing `by: "plan"` note. The notifier delivers that text verbatim as the one waking notice (contract fact plan-done-note) (decision-60)

One mechanism: the runner already does the I/O for landing and the report, and notices stay pure over wave events. No second notice path, and no I/O added to notify.ts.

Wave quiet/specification-12

From: plan-12

## Waking stays the notifier's existing rule (needsAnswer || startsTurn). The wave only changes which notices set those flags: the plan note startsTurn; failing proofs and failed land hooks needsAnswer; a plan wave's milestone-ending merge loses startsTurn (decision-61)

The owner asked for one small mechanism. Flags per notice are the existing seam, so the notifier needs no change.

Wave quiet/specification-12

From: plan-12

## A milestone of waves without a plan keeps waking with its complete notice (decision-62)

Those waves have no landing note. Their milestone end is the only 'nothing left to start' signal for the supervisor.

Wave quiet/specification-12

From: plan-12

## A plan whose waves all ended without a merge does not wake through a plan summary (decision-63)

landFinishedPlan lands only after a merge. Such a plan was given up (cancels by the supervisor, or failures, and failures wake through (b)).

Wave quiet/specification-12

From: plan-12

## The orchestrator's question, a passed-on question and plan_failed build on waveCard with the note text verbatim (decision-64)

The owner requires that a waking notice carry the full current state needed to act (wave, goal, tasks, open points) beside the question or error.

Wave quiet/specification-12

From: plan-12

## The docs for the new rules are a second documenter task (docs-wake) after docs, plan-summary and wake-rules (decision-65)

change_task cannot extend the pending docs task's `after`. Both docs tasks edit README/VIEWS, so they are ordered.

Wave quiet/specification-12

From: plan-12

## The lead's closing fields are optional params of orchestration_done, carried into the existing `orchestrated` wave event. The last event per wave stands, and every turn restates the fields in full (decision-66)

One existing path from the lead's tool into wave state. A lead cannot know which turn is its last, so 'latest replaces' needs no closing signal and no merge logic.

Wave quiet/specification-12

From: plan-12

## Breaking changes come from the leads' `breaking` entries plus migration scripts found by git diff (added scripts/migrate-*.ts per merged wave's merge range). Removed actions and fields are not detected from the code (decision-67)

The added migration scripts can be found reliably and cheaply. Detecting removed actions, fields or formats from a diff would need a parser per kind, so the lead names those.

Wave quiet/specification-12

From: plan-12

## S1 to S4 in planSummary are a separate task after plan-summary, not a message to its running coder (decision-68)

They need the WaveEvent type that lead-closing changes in src/waves.ts, a file plan-summary does not own. Ordering the work avoids a coder guessing that shape.

Wave quiet/specification-12

From: plan-12

## The docs for the closing fields are a third documenter task (docs-closing) after docs-wake and summary-closing (decision-69)

A pending task's `after` cannot be extended, and every docs task edits README.md, so they run in order.

Wave quiet/specification-12

From: plan-12
