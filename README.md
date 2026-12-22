# agent-factory

Background coding for agents. A **task** is one request in its own git worktree and branch: a coder agent (Pi) works in rounds, gates check them, a passed round lands on the target branch. A **wave** is a planned set of tasks on a branch of its own: each is reviewed, then how they fit together, and the wave lands as a whole. Agents and hosts reach one core (`src/core.ts`) through the CLI `factory` and the Pi extension. State is plain files.

## Concepts

| Term | Meaning |
|---|---|
| **task** | One request, worktree and branch, driven by a detached runner; role `coder` (default) or `documenter`; outside a wave it merges when its agent ends, unreviewed |
| **round** | A coder turn; in a wave, then gates and the reviewer; a failed round returns to the coder, up to `maxRounds`; `outputStopTokens` blocks it |
| **gates** | The `factory.yaml` commands that must pass on exactly the tree that lands |
| **wave** | Tasks on the branch `<target>-<tag with / as ->`, started by `after`, reviewed and landed by the runner as one commit; a `goal` wave gets an orchestrator |
| **plan, specification** | A plan is approved in the brainstorm; each specification is one wave's goal, built on the plan's central branch. A multi-repository plan lands once every specification is merged |
| **dependency** | A (repository, merged commit) a wave builds on, read-only at `.deps/<repo dir name>` |
| **point** | Something noted that no round acted on, `open` or `closed` |
| **contract** | Facts a wave's tasks work by, in the plan's store; architect and orchestrators write them, the supervisor changes them, a change reaches each wave listing it |
| **map** | The repository's directory overviews and per-file notes, written by scouts, coders and documenters, read with `map_read` |
| **scout** | A read-only agent answering a concern from the map and code |
| **card** | The readable form of an event (`VIEWS.md`) |
| **release** | The factory's code as one landed commit; `bun run promote` makes it current, `bun run rollback` the previous |
| **workspace** | A task without a factory coder: a long-lived worktree an outside agent edits itself (below) |
| **thread** | An agent run in the t3 engine: a read-only role child, or a coder or documenter |

## Invariants every step keeps

- Nothing reaches a target but a commit rebased onto it that passed the gates on exactly that tree; a target only fast-forwards
- Whoever approves a change did not write it; a reviewer never edits
- A wave never waits silently: a resting stage says why
- Every notice is delivered once per key, across restarts; it starts the supervisor's turn only if a plan is done, something failed or an agent asks
- Interrupted work is retried once, then goes to the supervisor

## Lifecycles

- **Task**: `running` → `reviewing` (a wave's task only) → `merging` → `done`; or `waiting_answer`, `blocked`, `cancelled`
- **Wave**: `queued` → `orchestrating` → `building` → `reviewing` → `merging` → `merged`; or `blocked` (`conflict`, `gates`, `dirty`, `infra`, `review_failed`, `rejected`), `cancelled`
- **Plan**: `declared` → waves merge → (`minors_declared`: a wave for the open minor points) → `landed`, or `landing_failed` (a fix wave, then landing again)

| Who | Decides |
|---|---|
| owner | the brainstorm: ideas, questions, decisions, specifications; approves a plan |
| supervisor | declares and corrects waves, answers, changes contracts, retries, approves, cancels; all recorded |
| architect | the contracts between a plan's specifications, when asked |
| orchestrator | a goal wave's tasks and contracts; answers coders; rules on a block or rejection twice, then the supervisor |
| coder, documenter | the change; ask and note |
| reviewer | approves or rejects; blocker and major findings start a round or a `fix:` task |
| factory | everything state decides: starts, merges, landings, where a notice goes |

## Target sync

A commit reaches every branch forked from it; each merges its source (target → plan central → wave branch → task worktree; a lone task or workspace its `mainBranch`). A task never merges the target directly, so its diff stays its own.

- **Gate first**: a target commit syncs once its `targetGate` proof is green; central and wave tips merge ungated
- **Turn boundaries**: a coder merges at turn ends, never mid-tool; uncommitted work is kept, conflicts leave markers
- **Landing**: a `keepCommits` merge; uncommitted files in the main checkout make it wait

## Workspaces

An outside agent host (gigachad) keeps a **workspace** per thread: a worktree in a pinned pi-slot on a branch forked from the default branch, set up as a task outside a wave is. It reuses sync, gates, merge and `after_land`: `WorkspaceView` in `src/answers.ts`.

- `open {repo, title, owner?}`: `owner` an opaque handle; refused with no free pi-slot
- `sync`: called at the agent's turn boundary, never mid-tool; the factory never touches the worktree. Merges the target's green commits (open work kept); markers set state `conflict`, the answer's `conflict` is the event to deliver. A changed lockfile reinstalls the slot's packages before gates
- `land`: a detached job: the read-only `committer` (`scout` tier) writes the message from the diff, a task's merge lands one gated commit at most once, `after_land`, release. A refusal (`lastLand.reason` `conflict`, `gates`, `empty`, `moved`, `failed`) keeps the work, state `open`
- `review`: a detached job; the reviewer judges the diff against `base`
- `release`: commits open work to the branch, frees the slot; the branch stays while the target lacks its commits
- Idle expiry: no `workspaces.*` call naming it for `workspaceIdleDays` (repo setting, default 7) releases it at the next `open` or `list`
- `tasks.wait {workspaces}` waits for a land or review; `get`, `list`, the wait resume an interrupted one
- Board: `waves.list` answers `workspaces`, a `workspace` tree row each (`VIEWS.md`)

## The supervisor's loop

1. Declare the whole plan: approve its brainstorm plan record (one wave per specification), else `waves.start` per wave with `after`; settle shared interfaces in contracts
2. Wait: notices arrive in Pi, else `tasks.wait`; decide from the view's `next:` line: answer, correct, retry after fixing the cause, or cancel
3. At landing read the plan's card, `plans.report`

## `factory.yaml`

The repository's contract with the factory, read from a target-branch commit, `settings` from the default branch's tip. Example: `src/base/factory.template.yaml`.

| Key | What |
|---|---|
| `hooks.after_create` | argv lists run in every new worktree (install packages) |
| `hooks.after_merge` | run in the primary checkout after a lockfile-changing merge |
| `hooks.after_land` | once per landing, detached, in the primary checkout; env `FACTORY_REPO`, `FACTORY_BRANCH`, `FACTORY_COMMIT`, `FACTORY_PLAN` |
| `gates` | fast checks (types, lint): after every coder turn of a wave's task and every task's merge |
| `task_gates` | optional: extra commands at every task's merge, after `gates` |
| `gates_at_task_merge` | `false`: a wave task's merge runs `task_gates` only (default `true`) |
| `merge_gates` | every check and suite: once per wave at its review (default: `gates`) |
| `protected` | globs the coder must not touch (default `.factory/**`) |
| `push` | push a landed target upstream (default `true`) |
| `render_map` | a landing first commits the changed rendered map (default `true`) |
| `review_preview`, `preview` | the app a reviewer checks live while a task changing a `user_visible` path is reviewed (`start`, `stop`: argv; `user_visible`: globs; `ready_timeout_s`, default 300); clients only |
| `settings` | repo settings (`maxRounds`, `models`, `roles`, `workspaceIdleDays`, ...) under start overrides |

Other keys are refused by name. A gate step exits 0 to pass, 75 for a broken environment, else fails; a failed step reruns once (passing then: `flaky`). Task gate runs get `FACTORY_BASE` and `FACTORY_CHANGED` (a file of the changed paths; both or neither); every other gate run runs the whole suite.

## Install

```bash
git clone https://github.com/patrickab/agent-factory
cd agent-factory
bun install
pi install "$PWD"   # Pi loads the extension from this clone
bun run promote     # the first release; again to run later landings
ln -s ~/.pi/agent/factory/releases/current/src/cli.ts ~/.local/bin/factory
```

- On PATH: `pi`, `git`, `bun`, `sh`, `awk`, `flock`, `sleep`; optional `systemd-run`, `memory-store`, `agent-worktree`; Linux
- Engine: `engine: { url, token }` in `<home>/agents.yaml` serves the tool server and supervisor threads; with `agents: true` agents are t3 threads, else Pi. The factory never starts it
- The target branch needs a committed `factory.yaml` (`/factory init` drafts one)

## Where state lives

`<agent dir>` is `PI_CODING_AGENT_DIR` (default `~/.pi/agent`), `<home>` `<agent dir>/factory/`, `<root>` `MEMORY_STORE_ROOT` (default `~/.pi/memory_store`).

| Where | What |
|---|---|
| `<home>/tasks/` | per task record, log, lock, inbox |
| `<home>/waves/` | per wave a link to its home, lock, log |
| `<home>/workspaces/` | per workspace its record |
| `<home>/threads/<session>.json`, `supervisors/<session>.json` | a thread; a bound supervisor |
| `<home>/tool-server/` | the tool server's state |
| `<home>/agents/<caller>.jsonl` | per agent launch, per task, wave, workspace, plan store or session |
| `<home>/agents.yaml` | per-machine `agents` override |
| `<home>/repos/`, `releases/` | registered repositories; releases (`current`, previous) |
| `<root>/<repo>/` (map store) | its map; per plan `owner-notes.md` (appended once per wave at landing) and `run/` (`plan.jsonl`, `plan.fold`, `contract/`, `report.md`) |
| `<root>/<repo>/<plan>/run/waves/<tag>/<id 8>/` | a wave's home: `wave.jsonl`, `.fold`, `orchestrator/`, `reviews/`, `sessions/` |
| repository git dir | `factory-merge.lock`, `factory-merge-pool/` (the merge queue); refs `refs/factory/...` |
| `<repo>/../worktrees/<repo>/` | worktrees of pi-slots, gate proofs, central branches |

`defaults.yaml`'s `agents` sets the extensions every factory pi loads and per role the extension tools, hidden tools and prompt fragments; `<home>/agents.yaml` replaces each key it sets whole. New threads also layer `~/.config/agents/place.md` and the repo's `.agents/place.md`.

Role files `roles/<role>.role.md` hold a reading role's fixed prompt (shared by Pi and threads), read-only built-in tools, served `factory` tools and `handoff` schema.

The **tool server** (one per machine, on demand) serves a run's token only its granted tools, each call in a child `src/agent-call.ts`. Orchestrator and coder threads resume across turns; others end revoked.

**Coder threads** (`engine.agents` true; the Pi path is otherwise unchanged):
- `roles/coder.role.md` is the coder's and documenter's prompt, built-in and served tools (no `handoff`); `harnesses` in `agents.yaml` (tier → harness id, default `pi-bare`)
- The task runner steers the thread through harness-bridge run hooks: a write outside the worktree is denied, `outputStopTokens` stops the round, at a run end it syncs the target and runs the round's pipeline as on Pi
- `ask` and `note` go to the task's outbox, drained at each run end; an ask rests the task until the answer arrives
- `<dir>/thread.json` maps a task's session to its engine threads; views and cost read transcript and usage through harness-bridge (`src/agents/thread-transcript.ts`)

**Thread supervisor**: a gigachad thread can take the supervisor role over MCP, through CLI-only actions gigachad's pi-host calls as `factory <action> '<json>' --call`:
- `grants.issue {role: "supervisor", tools}` answers an unbound grant (`mcpServer` url and header); needs a reachable engine
- `grants.bind {grant, session}` binds it once (`<home>/supervisors/<session>.json`); unbound grants live in the tool server's memory: after its restart issue anew
- `grants.revoke {session}` drops the session's tokens and binding (`{grant}`: an unbound grant)
- A second kit server (`supervisor-port`) serves `factory` and `brainstorm` as the Pi supervisor's; `brainstorm.open` comes first
- Notices (`src/pi/thread-supervisors.ts`): one wake line of at most 500 characters
